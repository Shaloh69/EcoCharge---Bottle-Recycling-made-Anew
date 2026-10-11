import { afterEach, describe, expect, it } from "vitest";

import {
  BOOT_LOOP_COUNT,
  BOOT_WINDOW_MS,
  MISSING_FRESH_MS,
  _resetBoardHealth,
  boardAlerts,
  boardMissing,
  describeReset,
  recordBoardEvent,
} from "./boardHealthService";

afterEach(() => _resetBoardHealth());

const t0 = 1_800_000_000_000;
const MIN = 60 * 1000;

describe("crash-loop alert", () => {
  it("stays quiet for a replug or a reflash", () => {
    recordBoardEvent(1, { t: "boot", fw: "5.11.0", rst: "power_on", crashes: 0 }, t0);
    recordBoardEvent(1, { t: "boot", fw: "5.11.0", rst: "power_on", crashes: 0 }, t0 + MIN);
    recordBoardEvent(1, { t: "boot", fw: "5.11.0", rst: "power_on", crashes: 0 }, t0 + 2 * MIN);

    expect(boardAlerts(1, "Lobby", t0 + 3 * MIN)).toEqual([]);
  });

  it("fires on the 2026-10-11 pattern: a boot about every minute", () => {
    for (let i = 0; i < BOOT_LOOP_COUNT; i++) {
      // The pre-5.11.0 board sends no rst or crashes at all.
      recordBoardEvent(1, { t: "boot", fw: "5.10.0" }, t0 + i * MIN);
    }
    const [a] = boardAlerts(1, "Lobby", t0 + BOOT_LOOP_COUNT * MIN);

    expect(a.type).toBe("board_restarting");
    expect(a.severity).toBe("high");
    expect(a.message).toContain(`restarted ${BOOT_LOOP_COUNT} times in 10 minutes`);
    expect(a.message).not.toContain("in a row");
    expect(a.timestamp.getTime()).toBe(t0);
  });

  it("fires on the board's own crash streak even when boot lines were lost", () => {
    recordBoardEvent(1, { t: "boot", fw: "5.11.0", rst: "int_wdt", crashes: 7 }, t0);
    const [a] = boardAlerts(1, "Lobby", t0 + MIN);

    expect(a.type).toBe("board_restarting");
    expect(a.message).toContain("restarted 1 time in 10 minutes, 7 crashes in a row");
    expect(a.message).toContain("froze and its watchdog restarted it");
  });

  it("clears by itself once the board stays up", () => {
    for (let i = 0; i < 6; i++) recordBoardEvent(1, { t: "boot", rst: "panic", crashes: i + 1 }, t0 + i * MIN);

    expect(boardAlerts(1, "Lobby", t0 + 6 * MIN)).toHaveLength(1);
    expect(boardAlerts(1, "Lobby", t0 + 5 * MIN + BOOT_WINDOW_MS)).toEqual([]);
  });

  it("keeps each kiosk separate", () => {
    for (let i = 0; i < 5; i++) recordBoardEvent(1, { t: "boot" }, t0 + i * MIN);

    expect(boardAlerts(2, "Annex", t0 + 5 * MIN)).toEqual([]);
  });
});

describe("missing-board alert (reported by the bridge)", () => {
  it("dates the alert from when the board went, not when the report came", () => {
    recordBoardEvent(1, { t: "controller_missing", missing_s: 300 }, t0);
    const [a] = boardAlerts(1, "Lobby", t0 + 1000);

    expect(a.type).toBe("board_missing");
    expect(a.message).toContain("Unplug its USB cable and plug it back in");
    expect(a.timestamp.getTime()).toBe(t0 - 300_000);
    expect(boardMissing(1, t0 + 1000)).toBe(true);
  });

  it("keeps the first start time across repeated reports", () => {
    recordBoardEvent(1, { t: "controller_missing", missing_s: 60 }, t0);
    recordBoardEvent(1, { t: "controller_missing", missing_s: 120 }, t0 + MIN);

    expect(boardAlerts(1, "Lobby", t0 + MIN)[0].timestamp.getTime()).toBe(t0 - 60_000);
  });

  it("goes stale when the bridge stops repeating it", () => {
    recordBoardEvent(1, { t: "controller_missing", missing_s: 60 }, t0);

    expect(boardMissing(1, t0 + MISSING_FRESH_MS)).toBe(false);
    expect(boardAlerts(1, "Lobby", t0 + MISSING_FRESH_MS)).toEqual([]);
  });

  it("clears on controller_back, and on a boot", () => {
    recordBoardEvent(1, { t: "controller_missing", missing_s: 60 }, t0);
    recordBoardEvent(1, { t: "controller_back" }, t0 + MIN);
    expect(boardMissing(1, t0 + MIN)).toBe(false);

    recordBoardEvent(1, { t: "controller_missing", missing_s: 60 }, t0 + 2 * MIN);
    recordBoardEvent(1, { t: "boot", rst: "power_on", crashes: 0 }, t0 + 3 * MIN);
    expect(boardMissing(1, t0 + 3 * MIN)).toBe(false);
  });
});

describe("events that are not ours", () => {
  it("are left alone", () => {
    expect(recordBoardEvent(1, { t: "pong" }, t0)).toBe(false);
    expect(boardAlerts(1, "Lobby", t0)).toEqual([]);
  });
});

describe("reset reasons in plain words", () => {
  it("names the ones the firmware sends", () => {
    expect(describeReset("panic")).toBe("it crashed");
    expect(describeReset("brownout")).toBe("its power dipped");
    expect(describeReset("task_wdt")).toContain("watchdog");
    expect(describeReset("something_new")).toBe("an unexpected reset");
    expect(describeReset(null)).toBeNull();
  });
});
