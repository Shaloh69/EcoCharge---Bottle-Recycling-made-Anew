import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import prisma from "../prisma";
import {
  CONVEYOR_FIELDS,
  MIN_STILL_MS,
  binWaitMs,
  boardPayload,
  conveyorValuesFrom,
  validateConveyor,
} from "./conveyorFields";
import { _resetApplied, appliedOnBoard, recordConveyorApplied } from "./conveyorConfigService";
import {
  FINISH_GRACE_MS,
  LEASE_RENEW_MS,
  RECORDER_GRACE_MS,
  RECORDER_STALE_MS,
  _resetDataset,
  _setLive,
  appendChunk,
  authorizeUpload,
  canClaim,
  chunkAction,
  claimRecorder,
  csvCell,
  isDatasetActive,
  kioskState,
  recorderDone,
  safeLabel,
  shouldRenewLease,
  signDownload,
  tick,
  verifyDownload,
} from "./datasetService";

const defaults = conveyorValuesFrom({});

describe("conveyor fields", () => {
  it("defaults equal the firmware's compile-time constants (nudge 500 ms since 5.13.0)", () => {
    expect(defaults).toMatchObject({
      scan_ms: 2000,
      nudge_ms: 500,
      scan_timeout_s: 60,
      bin_ms: 8000,
      recheck_ms: 4000,
      reject_ms: 10000,
      settle_ms: 1000,
      spd_scan: 100,
      spd_fast: 100,
      spd_rev: 100,
    });
  });

  it("accepts the defaults and edits inside the ranges", () => {
    expect(validateConveyor(defaults, defaults)).toEqual({});
    expect(validateConveyor({ bin_ms: 12000, spd_ds: 40 }, defaults)).toEqual({});
  });

  it("names the field and its range when a value is out of range", () => {
    const e = validateConveyor({ bin_ms: 500, spd_scan: 5 }, defaults);

    expect(e.bin_ms).toContain("between 2000 and 30000 ms");
    expect(e.spd_scan).toContain("between 20 and 100 %");
  });

  it("refuses fractions, strings and unknown keys", () => {
    const e = validateConveyor({ bin_ms: 8000.5, scan_ms: "2000", nope: 1 }, defaults);

    expect(e.bin_ms).toContain("whole number");
    expect(e.scan_ms).toContain("whole number");
    expect(e.nope).toContain("not a conveyor setting");
  });

  it("keeps a still window for the camera after each push", () => {
    const e = validateConveyor({ nudge_ms: 1600 }, defaults); // 2000 - 500 = 1500 max

    expect(e._).toContain(`${MIN_STILL_MS} ms`);
    // Lengthening the interval makes the same push legal.
    expect(validateConveyor({ nudge_ms: 1600, scan_ms: 3000 }, defaults)).toEqual({});
  });

  it("derives the kiosk's bin wait: 18 s at the factory defaults", () => {
    expect(binWaitMs(defaults)).toBe(18000);
    expect(binWaitMs({ ...defaults, bin_ms: 12000 })).toBe(22000);
  });

  it("sends the board exactly the keys its parser reads", () => {
    expect(Object.keys(boardPayload(defaults)).sort()).toEqual(
      CONVEYOR_FIELDS.map((f) => f.id).sort(),
    );
    expect(JSON.stringify({ cmd: "set_conveyor_config", ...boardPayload(defaults) }).length).toBeLessThan(250);
  });
});

describe("what the board applied", () => {
  afterEach(() => _resetApplied());
  const echo = { ...boardPayload(defaults), clamped: false };

  it("matches when the board reports the current values", () => {
    recordConveyorApplied(1, echo, 1000);
    expect(appliedOnBoard(1, defaults)).toMatchObject({ at: 1000, clamped: false, matches: true });
  });

  it("flags a board that clamped or kept an old value", () => {
    recordConveyorApplied(1, { ...echo, bin_ms: 30000, clamped: true }, 1000);
    const a = appliedOnBoard(1, { ...defaults, bin_ms: 45000 });

    expect(a?.clamped).toBe(true);
    expect(a?.matches).toBe(false);
  });

  it("ignores a partial echo rather than trusting it", () => {
    recordConveyorApplied(1, { scan_ms: 2000 });
    expect(appliedOnBoard(1)).toBeNull();
  });
});

describe("recorder claim", () => {
  const c = { clientId: "page-A-12345", token: "t", lastSeen: 1000 };

  it("is open when nobody holds it, or the holder asks again", () => {
    expect(canClaim(undefined, "page-B-12345", 0)).toBe(true);
    expect(canClaim(c, "page-A-12345", 1001)).toBe(true);
  });

  it("refuses a second page while the first is alive, and allows it once it is gone", () => {
    expect(canClaim(c, "page-B-12345", 1000 + RECORDER_STALE_MS - 1)).toBe(false);
    expect(canClaim(c, "page-B-12345", 1000 + RECORDER_STALE_MS)).toBe(true);
  });
});

describe("chunk offsets", () => {
  it("appends at the end, skips a repeat, and reports a gap", () => {
    expect(chunkAction(100, 100)).toEqual({ kind: "append" });
    expect(chunkAction(100, 40)).toEqual({ kind: "duplicate" });
    expect(chunkAction(100, 160)).toEqual({ kind: "gap", have: 100 });
    expect(chunkAction(0, 0)).toEqual({ kind: "append" });
  });
});

describe("belt lease", () => {
  const s = { startedAt: 0, conveyor: true };

  it("never runs a belt the admin did not ask for", () => {
    expect(shouldRenewLease({ ...s, conveyor: false }, undefined, 1000)).toBe(false);
  });

  it("runs during the start-up grace, then only while a recorder is alive", () => {
    expect(shouldRenewLease(s, undefined, RECORDER_GRACE_MS - 1)).toBe(true);
    expect(shouldRenewLease(s, undefined, RECORDER_GRACE_MS + 1)).toBe(false);
    const alive = { clientId: "x", token: "t", lastSeen: 500_000 };

    expect(shouldRenewLease(s, alive, 500_000 + 1000)).toBe(true);
  });

  it("stops renewing when the recorder goes quiet, so the board's lease runs out", () => {
    const gone = { clientId: "x", token: "t", lastSeen: 500_000 };

    expect(shouldRenewLease(s, gone, 500_000 + RECORDER_STALE_MS * 2)).toBe(false);
  });
});

describe("small helpers", () => {
  it("makes a download name from the label", () => {
    expect(safeLabel("Plastic 500 mL / clear!")).toBe("plastic-500-ml-clear");
    expect(safeLabel("!!!")).toBe("dataset");
    expect(safeLabel("x".repeat(100)).length).toBe(40);
  });

  it("quotes csv cells that need it", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });

  it("signs download links that carry only a dataset id", () => {
    const t = signDownload(42);

    expect(verifyDownload(t)).toBe(42);
    expect(verifyDownload(t + "x")).toBeNull();
    expect(verifyDownload("nonsense")).toBeNull();
  });
});

describe("a running session", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dataset-test-"));
    process.env.DATASET_PATH = dir;
    fs.mkdirSync(path.join(dir, "session_7"), { recursive: true });
    _setLive(1, {
      sessionId: 7,
      kioskId: 1,
      startedAt: Date.now(),
      conveyor: true,
      closing: false,
      closingSince: 0,
      lastActivity: Date.now(),
      finishedVideos: new Set(),
      recorderDone: false,
      lastLease: Date.now(),
    });
  });
  afterEach(() => {
    _resetDataset();
    vi.restoreAllMocks();
    delete process.env.DATASET_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("puts the kiosk out of service, for that kiosk only", () => {
    expect(isDatasetActive(1)).toBe(true);
    expect(isDatasetActive(2)).toBe(false);
    expect(kioskState(1)).toEqual({ active: true, closing: false, sessionId: 7 });
    expect(kioskState(2)).toEqual({ active: false, closing: false, sessionId: null });
  });

  it("hands the recorder role to one page and only its token uploads", () => {
    const a = claimRecorder(1, "page-A-12345");
    const b = claimRecorder(1, "page-B-12345");

    expect(a?.sessionId).toBe(7);
    expect(b).toBeNull();
    expect(authorizeUpload(7, a!.token)).not.toBeNull();
    expect(authorizeUpload(7, "wrong")).toBeNull();
    expect(authorizeUpload(8, a!.token)).toBeNull();
    expect(claimRecorder(2, "page-C-12345")).toBeNull();
  });

  it("a re-claim by the same page replaces its token", () => {
    const a = claimRecorder(1, "page-A-12345")!;
    const again = claimRecorder(1, "page-A-12345")!;

    expect(authorizeUpload(7, a.token)).toBeNull();
    expect(authorizeUpload(7, again.token)).not.toBeNull();
  });

  it("writes chunks in order, ignores a repeat, and refuses a gap without corrupting the file", async () => {
    vi.spyOn(prisma.datasetVideo, "upsert").mockResolvedValue({} as never);
    const l = authorizeUpload(7, claimRecorder(1, "page-A-12345")!.token)!;
    const file = path.join(dir, "session_7", "video_0.webm");

    expect(await appendChunk(l, 0, 0, Buffer.from("AAAA"))).toEqual({ kind: "append", size: 4 });
    expect(await appendChunk(l, 0, 4, Buffer.from("BBBB"))).toEqual({ kind: "append", size: 8 });
    // The ack for the second chunk was lost, so the recorder sends it again.
    expect(await appendChunk(l, 0, 4, Buffer.from("BBBB"))).toEqual({ kind: "duplicate", size: 8 });
    // Something went missing: the recorder thinks 12 bytes went in.
    expect(await appendChunk(l, 0, 12, Buffer.from("DDDD"))).toEqual({ kind: "gap", size: 8 });
    expect(fs.readFileSync(file, "utf8")).toBe("AAAABBBB");
  });

  it("rejects empty chunks", async () => {
    const l = authorizeUpload(7, claimRecorder(1, "page-A-12345")!.token)!;

    await expect(appendChunk(l, 0, 0, Buffer.alloc(0))).rejects.toMatchObject({ status: 400 });
  });

  it("queues a lease while a recorder is alive, but not twice inside one renewal period", async () => {
    const q = vi.spyOn(prisma.deviceCommand, "updateMany").mockResolvedValue({ count: 0 } as never);
    const c = vi.spyOn(prisma.deviceCommand, "create").mockResolvedValue({ id: 1 } as never);

    vi.spyOn(prisma.systemSetting, "findMany").mockResolvedValue([] as never);
    const l = authorizeUpload(7, claimRecorder(1, "page-A-12345")!.token)!;
    const t0 = Date.now() + LEASE_RENEW_MS + 1000;

    // A live recorder uploads every few seconds, so it was heard just now.
    l.claim!.lastSeen = t0 - 1000;
    await tick(t0);
    l.claim!.lastSeen = t0 + 4000;
    await tick(t0 + 5000);
    expect(c).toHaveBeenCalledTimes(1);
    expect(JSON.parse(c.mock.calls[0][0].data.payload as string)).toEqual({ on: 1, lease_s: 120 });
    void q;
  });

  it("hands a closing session to processing once the recorder says it is done", async () => {
    vi.spyOn(prisma.systemSetting, "findMany").mockResolvedValue([] as never);
    const found = vi.spyOn(prisma.datasetSession, "findUnique").mockResolvedValue(null as never);
    const l = authorizeUpload(7, claimRecorder(1, "page-A-12345")!.token)!;

    l.closing = true;
    l.closingSince = Date.now();
    recorderDone(l);
    await tick(Date.now() + 100);
    expect(isDatasetActive(1)).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(found).toHaveBeenCalled();
  });

  it("does not wait forever for a recorder that vanished while closing", async () => {
    vi.spyOn(prisma.systemSetting, "findMany").mockResolvedValue([] as never);
    vi.spyOn(prisma.datasetSession, "findUnique").mockResolvedValue(null as never);
    const l = authorizeUpload(7, claimRecorder(1, "page-A-12345")!.token)!;

    l.closing = true;
    l.closingSince = Date.now();
    await tick(Date.now() + 1000);
    expect(isDatasetActive(1)).toBe(true); // still within the grace
    await tick(Date.now() + FINISH_GRACE_MS + 1000);
    expect(isDatasetActive(1)).toBe(false);
  });
});
