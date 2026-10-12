import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import jwt from "jsonwebtoken";

import prisma from "../prisma";
import { config } from "../config";
import { log } from "../logger";
import { queueCommand } from "./commandService";
import { getSettings, n } from "./settingsService";

/**
 * Dataset gathering (user, 2026-10-12).
 *
 * The admin takes a kiosk out of service. The belt runs forward on a LEASE,
 * the kiosk's own camera records one continuous video and uploads it in chunks,
 * and when the admin stops the session the video is cut into frames with
 * ffmpeg, listed in a manifest and zipped for download.
 *
 * The camera is in the kiosk's browser (camera permission lives there), so the
 * browser records and the API receives. Three things keep that safe:
 *
 *  - The belt is on a lease the board enforces (bottle_fsm_dataset). The server
 *    renews it every LEASE_RENEW_MS, but ONLY while a recorder is connected: a
 *    belt that runs with nothing watching it is just wear. If the server, the
 *    bridge or the USB cable dies the lease runs out and the board stops it.
 *  - Uploads need a per-session token, handed to the first page that claims the
 *    session (see claimRecorder). The kiosk has no credentials of its own, so
 *    this is what stops a stranger writing into the dataset.
 *  - A session ends by itself after dataset_max_minutes.
 */

// ── Paths ────────────────────────────────────────────────────────────────────

/** Where sessions live. Set DATASET_PATH on the host; the default sits beside the media folder. */
export function datasetRoot(): string {
  return process.env.DATASET_PATH
    ? path.resolve(process.env.DATASET_PATH)
    : path.resolve(config.MEDIA_STORAGE_PATH, "..", "dataset");
}

export function sessionDir(id: number): string {
  return path.join(datasetRoot(), `session_${id}`);
}

export const videoFile = (id: number, index: number) =>
  path.join(sessionDir(id), `video_${index}.webm`);
export const zipFile = (id: number) =>
  path.join(sessionDir(id), `session_${id}.zip`);

export function resolveFfmpeg(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  for (const c of ["D:\\EcoCharge\\tools\\ffmpeg.exe"]) {
    if (fs.existsSync(c)) return c;
  }

  return "ffmpeg";
}

const TAR =
  process.platform === "win32" ? "C:\\Windows\\System32\\tar.exe" : "tar";

// ── Pure decisions (unit-tested) ─────────────────────────────────────────────

/** How often the board's belt lease is renewed, and how long each renewal lasts. */
export const LEASE_RENEW_MS = 45_000;
export const LEASE_SECONDS = 120;
/** A recorder that has been silent this long is gone. Chunks arrive every ~4 s. */
export const RECORDER_STALE_MS = 20_000;
/**
 * The belt is only kept running while a recorder is alive, with grace at the
 * start for the kiosk page to notice the session and claim it.
 */
export const RECORDER_GRACE_MS = 120_000;
/** After Stop, how long the kiosk has to upload its last chunk. */
export const FINISH_GRACE_MS = 45_000;

export interface Claim {
  clientId: string;
  token: string;
  lastSeen: number;
}

/**
 * May `clientId` take over the recorder role? Yes if nobody holds it, the
 * holder is the same page asking again, or the holder has gone quiet.
 */
export function canClaim(
  current: Claim | undefined,
  clientId: string,
  now: number,
): boolean {
  if (!current) return true;
  if (current.clientId === clientId) return true;

  return now - current.lastSeen >= RECORDER_STALE_MS;
}

export type ChunkAction =
  | { kind: "append" }
  | { kind: "duplicate" }
  | { kind: "gap"; have: number };

/**
 * Where does a chunk that claims to start at byte `offset` go, given that the
 * file already holds `have` bytes? Offsets make a retry harmless: a chunk the
 * server already wrote (its ack was lost) is recognised and skipped instead of
 * being appended twice and corrupting the video.
 */
export function chunkAction(have: number, offset: number): ChunkAction {
  if (offset === have) return { kind: "append" };
  if (offset < have) return { kind: "duplicate" };

  return { kind: "gap", have };
}

/** Should the belt lease be renewed right now? */
export function shouldRenewLease(
  s: { startedAt: number; conveyor: boolean },
  claim: Claim | undefined,
  now: number,
): boolean {
  if (!s.conveyor) return false;
  if (claim && now - claim.lastSeen < RECORDER_STALE_MS * 2) return true;

  // Not claimed yet (or the recorder just vanished): only the start-up grace.
  return !claim && now - s.startedAt < RECORDER_GRACE_MS;
}

export function frameName(videoIndex: number, n: number): string {
  return `v${videoIndex}_${String(n).padStart(6, "0")}.jpg`;
}

/** A filename-safe piece of the label for the download name. */
export function safeLabel(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "dataset"
  );
}

export function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// ── Live state (in memory) ───────────────────────────────────────────────────

interface Live {
  sessionId: number;
  kioskId: number;
  startedAt: number;
  conveyor: boolean;
  /** Stop was pressed; the kiosk is flushing its last chunk. */
  closing: boolean;
  closingSince: number;
  claim?: Claim;
  /** Last time any chunk or finish arrived (to end the closing grace early). */
  lastActivity: number;
  finishedVideos: Set<number>;
  /** The recorder said it has nothing more to send. */
  recorderDone: boolean;
  /** When the belt lease was last queued. */
  lastLease: number;
}

const live = new Map<number, Live>(); // by kioskId

/** The kiosk screen needs this on every poll; it must not touch the database. */
export function kioskState(kioskId: number): {
  active: boolean;
  closing: boolean;
  sessionId: number | null;
} {
  const l = live.get(kioskId);

  return l
    ? { active: !l.closing, closing: l.closing, sessionId: l.sessionId }
    : { active: false, closing: false, sessionId: null };
}

/** True while the kiosk is out of service for dataset gathering. */
export function isDatasetActive(kioskId: number): boolean {
  return live.has(kioskId);
}

export function liveInfo(kioskId: number) {
  const l = live.get(kioskId);

  if (!l) return null;
  const now = Date.now();

  return {
    session_id: l.sessionId,
    closing: l.closing,
    recorder_connected: !!l.claim && now - l.claim.lastSeen < RECORDER_STALE_MS,
    recorder_last_seen_s: l.claim
      ? Math.round((now - l.claim.lastSeen) / 1000)
      : null,
  };
}

/** Test seam only. */
export function _resetDataset() {
  live.clear();
}
export function _setLive(kioskId: number, l: Live) {
  live.set(kioskId, l);
}

// ── Sessions ─────────────────────────────────────────────────────────────────

export class DatasetError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function queueLease(kioskId: number, on: boolean) {
  await prisma.deviceCommand.updateMany({
    where: { kioskId, commandType: "dataset_mode", status: "PENDING" },
    data: { status: "EXPIRED" },
  });
  await queueCommand(kioskId, "dataset_mode", {
    on: on ? 1 : 0,
    lease_s: LEASE_SECONDS,
  });
}

export async function startSession(p: {
  kioskId: number;
  label: string;
  notes?: string | null;
  fps: number;
  conveyor: boolean;
  adminId: number | null;
}) {
  if (live.size > 0) {
    throw new DatasetError(
      409,
      "already_running",
      "A dataset session is already running. Stop it first.",
    );
  }
  if (!(await prisma.kiosk.findUnique({ where: { id: p.kioskId } }))) {
    throw new DatasetError(404, "kiosk_not_found", "That kiosk does not exist.");
  }

  const session = await prisma.datasetSession.create({
    data: {
      kioskId: p.kioskId,
      label: p.label,
      notes: p.notes ?? null,
      fps: p.fps,
      conveyor: p.conveyor,
      startedBy: p.adminId,
    },
  });

  await fs.promises.mkdir(path.join(sessionDir(session.id), "frames"), {
    recursive: true,
  });
  const now = Date.now();

  live.set(p.kioskId, {
    sessionId: session.id,
    kioskId: p.kioskId,
    startedAt: now,
    conveyor: p.conveyor,
    closing: false,
    closingSince: 0,
    lastActivity: now,
    finishedVideos: new Set(),
    recorderDone: false,
    lastLease: now,
  });

  // Whoever is at the kiosk is walked off: their tokens die with the session.
  const ended = await prisma.kioskSession.updateMany({
    where: { kioskId: p.kioskId, endedAt: null },
    data: { endedAt: new Date() },
  });

  log.admin(
    `DATASET START — session #${session.id} "${p.label}" kiosk #${p.kioskId} ` +
      `fps=${p.fps} conveyor=${p.conveyor} (ended ${ended.count} visit(s))`,
  );
  if (p.conveyor) await queueLease(p.kioskId, true);

  return session;
}

/** Stop recording. Processing starts once the kiosk has flushed (or the grace ends). */
export async function stopSession(kioskId: number, why = "admin") {
  const l = live.get(kioskId);

  if (!l) throw new DatasetError(404, "not_running", "No dataset session is running.");
  if (l.closing) return l.sessionId;
  l.closing = true;
  l.closingSince = Date.now();
  l.lastActivity = Date.now();

  await prisma.datasetSession.update({
    where: { id: l.sessionId },
    data: { status: "processing", endedAt: new Date() },
  });
  log.admin(`DATASET STOP — session #${l.sessionId} (${why}); waiting for the kiosk to flush`);
  if (l.conveyor) await queueLease(kioskId, false);

  return l.sessionId;
}

/** Hand the recorder role to a kiosk page. Returns null if another page holds it. */
export function claimRecorder(kioskId: number, clientId: string, now = Date.now()) {
  const l = live.get(kioskId);

  if (!l || l.closing) return null;
  if (!canClaim(l.claim, clientId, now)) return null;
  const token = crypto.randomBytes(24).toString("hex");

  l.claim = { clientId, token, lastSeen: now };

  return { sessionId: l.sessionId, token };
}

/** The live session a bearer token belongs to, or null. */
export function authorizeUpload(sessionId: number, token: string): Live | null {
  for (const l of live.values()) {
    if (l.sessionId !== sessionId || !l.claim) continue;
    const a = Buffer.from(l.claim.token);
    const b = Buffer.from(token);

    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return l;
  }

  return null;
}

const MAX_CHUNK_BYTES = 16 * 1024 * 1024;

export async function appendChunk(
  l: Live,
  videoIndex: number,
  offset: number,
  data: Buffer,
): Promise<{ kind: ChunkAction["kind"]; size: number }> {
  if (data.length === 0 || data.length > MAX_CHUNK_BYTES) {
    throw new DatasetError(400, "bad_chunk", "Empty or oversized chunk.");
  }
  const file = videoFile(l.sessionId, videoIndex);
  let have = 0;

  try {
    have = (await fs.promises.stat(file)).size;
  } catch {
    /* first chunk of this video */
  }
  const act = chunkAction(have, offset);

  if (l.claim) l.claim.lastSeen = Date.now();
  l.lastActivity = Date.now();
  if (act.kind !== "append") return { kind: act.kind, size: have };

  await fs.promises.appendFile(file, data);
  const size = have + data.length;

  await prisma.datasetVideo.upsert({
    where: { sessionId_index: { sessionId: l.sessionId, index: videoIndex } },
    update: { bytes: size },
    create: { sessionId: l.sessionId, index: videoIndex, bytes: size },
  });

  return { kind: "append", size };
}

export async function finishVideo(l: Live, videoIndex: number) {
  l.lastActivity = Date.now();
  l.finishedVideos.add(videoIndex);
  await prisma.datasetVideo.updateMany({
    where: { sessionId: l.sessionId, index: videoIndex },
    data: { complete: true },
  });
}

/** The recorder is leaving: it has nothing more to send. */
export function recorderDone(l: Live) {
  l.lastActivity = Date.now();
  if (l.claim) l.claim.lastSeen = 0;
  l.recorderDone = true;
}

// ── Processing ───────────────────────────────────────────────────────────────

let chain: Promise<void> = Promise.resolve();

/** Frames are cut one session at a time: ffmpeg is heavy and the host is shared. */
export function enqueueProcessing(sessionId: number): Promise<void> {
  chain = chain.then(() => processSession(sessionId)).catch(() => undefined);

  return chain;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`${path.basename(cmd)}: ${(stderr || err.message).slice(-400)}`));
        else resolve(String(stdout));
      },
    );
  });
}

export async function processSession(sessionId: number): Promise<void> {
  const session = await prisma.datasetSession.findUnique({
    where: { id: sessionId },
    include: { videos: { orderBy: { index: "asc" } } },
  });

  if (!session) return;
  await prisma.datasetSession.update({
    where: { id: sessionId },
    data: { status: "processing", error: null },
  });
  const dir = sessionDir(sessionId);
  const framesDir = path.join(dir, "frames");

  try {
    await fs.promises.rm(framesDir, { recursive: true, force: true });
    await fs.promises.mkdir(framesDir, { recursive: true });
    const ffmpeg = resolveFfmpeg();
    const rows: string[] = ["frame,video,time_s,label,session"];
    let total = 0;

    for (const v of session.videos) {
      const file = videoFile(sessionId, v.index);

      if (!fs.existsSync(file) || fs.statSync(file).size < 1024) {
        await prisma.datasetVideo.update({
          where: { id: v.id },
          data: { error: "The video file is empty.", frameCount: 0 },
        });
        continue;
      }
      try {
        await run(
          ffmpeg,
          [
            "-hide_banner", "-loglevel", "error", "-y",
            "-i", file,
            "-vf", `fps=${session.fps}`,
            "-q:v", "2",
            path.join(framesDir, `v${v.index}_%06d.jpg`),
          ],
          30 * 60 * 1000,
        );
        const mine = (await fs.promises.readdir(framesDir))
          .filter((f) => f.startsWith(`v${v.index}_`))
          .sort();

        mine.forEach((f, i) => {
          rows.push(
            [f, `video_${v.index}.webm`, (i / session.fps).toFixed(3), csvCell(session.label), String(sessionId)].join(","),
          );
        });
        total += mine.length;
        await prisma.datasetVideo.update({
          where: { id: v.id },
          data: {
            frameCount: mine.length,
            durationS: mine.length / session.fps,
            error: null,
          },
        });
      } catch (e) {
        await prisma.datasetVideo.update({
          where: { id: v.id },
          data: { error: (e as Error).message.slice(0, 500), frameCount: 0 },
        });
      }
    }

    if (total === 0) {
      throw new Error("No frames could be extracted from the recorded video.");
    }
    await fs.promises.writeFile(path.join(dir, "manifest.csv"), rows.join("\n") + "\n");
    await fs.promises.rm(zipFile(sessionId), { force: true });
    // tar -a picks the zip format from the extension; it ships with Windows.
    await run(TAR, ["-a", "-c", "-f", zipFile(sessionId), "-C", dir, "frames", "manifest.csv"], 30 * 60 * 1000);

    const all = await prisma.datasetVideo.findMany({ where: { sessionId } });

    await prisma.datasetSession.update({
      where: { id: sessionId },
      data: {
        status: "ready",
        processedAt: new Date(),
        videoCount: all.filter((v) => v.bytes > 0).length,
        frameCount: total,
        videoBytes: all.reduce((a, v) => a + v.bytes, 0),
        zipBytes: fs.statSync(zipFile(sessionId)).size,
        error: null,
      },
    });
    log.admin(`DATASET READY — session #${sessionId}: ${total} frames`);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);

    log.error("Dataset", `session #${sessionId} failed: ${msg}`);
    await prisma.datasetSession
      .update({ where: { id: sessionId }, data: { status: "failed", error: msg } })
      .catch(() => undefined);
  }
}

// ── Download links ───────────────────────────────────────────────────────────

/** A short-lived link, because a browser download cannot send the admin's token. */
export function signDownload(sessionId: number): string {
  return jwt.sign({ typ: "dataset_dl", sid: sessionId }, config.JWT_SECRET, {
    expiresIn: "5m",
  });
}

export function verifyDownload(token: string): number | null {
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as {
      typ?: string;
      sid?: number;
    };

    return p.typ === "dataset_dl" && typeof p.sid === "number" ? p.sid : null;
  } catch {
    return null;
  }
}

export async function deleteSession(sessionId: number) {
  const s = await prisma.datasetSession.findUnique({ where: { id: sessionId } });

  if (!s) throw new DatasetError(404, "not_found", "No such session.");
  for (const l of live.values()) {
    if (l.sessionId === sessionId) {
      throw new DatasetError(409, "running", "Stop the session before deleting it.");
    }
  }
  if (s.status === "processing") {
    throw new DatasetError(409, "processing", "It is still being processed.");
  }
  const dir = sessionDir(sessionId);

  // Belt and braces: never remove anything outside the dataset folder.
  if (path.dirname(dir) === datasetRoot()) {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
  await prisma.datasetSession.delete({ where: { id: sessionId } });
  log.admin(`DATASET DELETE — session #${sessionId}`);
}

// ── The loop: belt lease, max length, finishing ──────────────────────────────

let timer: NodeJS.Timeout | null = null;

export async function tick(now = Date.now()) {
  for (const [kioskId, l] of [...live.entries()]) {
    if (l.closing) {
      const quiet = now - l.lastActivity > 8_000;
      if (l.recorderDone || (quiet && now - l.closingSince > 12_000) || now - l.closingSince > FINISH_GRACE_MS) {
        live.delete(kioskId);
        void enqueueProcessing(l.sessionId);
      }
      continue;
    }
    const s = await getSettings();
    const maxMs = n(s, "dataset_max_minutes") * 60_000;

    if (maxMs > 0 && now - l.startedAt > maxMs) {
      log.admin(`DATASET AUTO-STOP — session #${l.sessionId} hit ${n(s, "dataset_max_minutes")} min`);
      await stopSession(kioskId, "time limit");
      continue;
    }
    if (now - l.lastLease >= LEASE_RENEW_MS && shouldRenewLease(l, l.claim, now)) {
      l.lastLease = now;
      await queueLease(kioskId, true);
    }
  }
}

export function startDatasetLoop() {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((e) => log.error("Dataset", `loop: ${(e as Error).message}`));
  }, LEASE_RENEW_MS / 3);
}

/**
 * After an API restart: a session that was recording is closed (its recorder
 * has no token any more; the belt lease runs out by itself) and anything that
 * was mid-processing is processed again.
 */
export async function recoverDatasetSessions() {
  const stuck = await prisma.datasetSession.findMany({
    where: { status: { in: ["recording", "processing"] } },
  });

  for (const s of stuck) {
    if (s.status === "recording") {
      await prisma.datasetSession.update({
        where: { id: s.id },
        data: { status: "processing", endedAt: s.endedAt ?? new Date() },
      });
    }
    void enqueueProcessing(s.id);
  }
  if (stuck.length) log.admin(`DATASET RECOVER — re-processing ${stuck.length} session(s)`);
}
