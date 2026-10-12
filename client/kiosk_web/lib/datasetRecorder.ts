"use client";
import { datasetApi } from "@/lib/dataset";

/**
 * Records the kiosk camera and uploads it to the API as it goes.
 *
 * One continuous video, "uncut": MediaRecorder runs the whole session and hands
 * over a chunk every CHUNK_MS. Every few minutes (the segment length from the
 * server) a new recorder takes over on the same camera stream, so each FILE is
 * complete and playable by itself and one lost file never costs the session.
 * Between files nothing is skipped: the old recorder stops and the new one
 * starts in the same tick.
 *
 * Uploads are strictly in order, and each says where in the file it belongs
 * (`offset`). That makes a retry harmless: if the answer to a chunk was lost,
 * the server recognises the repeat and keeps one copy. If the server holds
 * FEWER bytes than the recorder thinks it sent, the file cannot be repaired by
 * sending more, so that file is abandoned and a new one starts.
 */

const CHUNK_MS = 4000;
const VIDEO_BPS = 2_000_000;
/** About ten minutes of video. Past this the network is not keeping up. */
const MAX_QUEUE = 150;

const MIME_PREFERENCE = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

type Item =
  | { kind: "chunk"; video: number; blob: Blob }
  | { kind: "finish"; video: number };

export interface RecorderStatus {
  phase: "starting" | "waiting" | "recording" | "flushing" | "done" | "error";
  message: string;
  uploadedBytes: number;
  queued: number;
  startedAt: number | null;
  video: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DatasetRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private token = "";
  private sessionId = 0;
  private segmentMs = 600_000;
  private queue: Item[] = [];
  private offsets = new Map<number, number>();
  private broken = new Set<number>();
  private video = -1;
  private stopping = false;
  private finished = false;
  private rotateTimer: ReturnType<typeof setTimeout> | null = null;
  private uploaded = 0;
  private startedAt: number | null = null;
  private status: RecorderStatus;
  private readonly clientId = crypto.randomUUID();

  constructor(
    private readonly kioskId: number,
    private readonly onStatus: (s: RecorderStatus) => void,
    private readonly preview: () => HTMLVideoElement | null,
  ) {
    this.status = {
      phase: "starting",
      message: "Starting",
      uploadedBytes: 0,
      queued: 0,
      startedAt: null,
      video: 0,
    };
  }

  private set(p: Partial<RecorderStatus>) {
    this.status = {
      ...this.status,
      queued: this.queue.length,
      uploadedBytes: this.uploaded,
      startedAt: this.startedAt,
      video: Math.max(0, this.video),
      ...p,
    };
    this.onStatus(this.status);
  }

  /** Runs until the session ends. Resolves when everything is sent. */
  async run(): Promise<void> {
    void this.pump();
    try {
      await this.openCamera();
      await this.claim();
      if (this.stopping) return;
      this.startSegment();
      this.startedAt = Date.now();
      this.set({ phase: "recording", message: "Recording" });
    } catch (e) {
      this.set({ phase: "error", message: (e as Error).message });
    }
  }

  private async openCamera() {
    // The same constraints the deposit screen uses, so the dataset looks like
    // what the scanner will actually see.
    for (;;) {
      if (this.stopping) throw new Error("Stopped");
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        const el = this.preview();

        if (el) el.srcObject = this.stream;

        return;
      } catch {
        this.set({ phase: "waiting", message: "Camera not available - retrying" });
        await sleep(5000);
      }
    }
  }

  private async claim(): Promise<void> {
    for (;;) {
      if (this.stopping) return;
      try {
        const r = await datasetApi.claim(this.kioskId, this.clientId);

        if (r.ok) {
          this.token = r.token;
          this.sessionId = r.sessionId;
          this.segmentMs = Math.max(30, r.segmentS) * 1000;

          return;
        }
        if (r.status === 404) throw new Error("The session has ended");
        this.set({
          phase: "waiting",
          message: "Another screen is recording - waiting",
        });
      } catch (e) {
        if ((e as Error).message === "The session has ended") throw e;
        this.set({ phase: "waiting", message: "Server not reachable - retrying" });
      }
      await sleep(5000);
    }
  }

  private pickMime(): string | undefined {
    return MIME_PREFERENCE.find((m) => MediaRecorder.isTypeSupported(m));
  }

  private startSegment() {
    if (!this.stream || this.stopping) return;
    const index = ++this.video;
    const rec = new MediaRecorder(this.stream, {
      mimeType: this.pickMime(),
      videoBitsPerSecond: VIDEO_BPS,
    });

    this.rec = rec;
    rec.ondataavailable = (e) => {
      if (!e.data || e.data.size === 0 || this.broken.has(index)) return;
      if (this.queue.length >= MAX_QUEUE) {
        // The network is not keeping up. Abandon this file rather than send it
        // with a hole in it, and start a fresh one.
        this.broken.add(index);
        this.set({ message: "Network too slow - starting a new file" });
        if (this.video === index) queueMicrotask(() => this.rotate());

        return;
      }
      this.queue.push({ kind: "chunk", video: index, blob: e.data });
      this.set({});
    };
    rec.onstop = () => {
      this.queue.push({ kind: "finish", video: index });
      if (!this.stopping && this.rec === rec) this.startSegment();
    };
    rec.start(CHUNK_MS);
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    this.rotateTimer = setTimeout(() => this.rotate(), this.segmentMs);
  }

  /** End this file and begin the next one on the same camera. */
  private rotate() {
    const rec = this.rec;

    if (rec && rec.state !== "inactive") rec.stop();
    else if (!this.stopping) this.startSegment();
  }

  private async pump(): Promise<void> {
    let wait = 1000;

    while (!this.finished) {
      const item = this.queue[0];

      if (!item) {
        await sleep(300);
        continue;
      }
      try {
        if (item.kind === "finish") {
          await datasetApi.finish(this.sessionId, this.token, { video: item.video });
          this.queue.shift();
          this.set({});
          continue;
        }
        if (this.broken.has(item.video)) {
          this.queue.shift();
          continue;
        }
        const off = this.offsets.get(item.video) ?? 0;
        const r = await datasetApi.chunk(
          this.sessionId,
          this.token,
          item.video,
          off,
          item.blob,
        );

        if (r.status === 401) {
          // Token no longer valid: take the recorder role again.
          await this.claim();
          continue;
        }
        if (r.status === 409) {
          this.broken.add(item.video);
          this.queue.shift();
          if (this.video === item.video && !this.stopping) this.rotate();
          continue;
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        this.offsets.set(item.video, r.size);
        this.uploaded += item.blob.size;
        this.queue.shift();
        wait = 1000;
        this.set({});
      } catch {
        this.set({ message: "Upload failed - retrying" });
        await sleep(wait);
        wait = Math.min(wait * 2, 10_000);
      }
    }
  }

  /** Stop recording, send everything that is left, tell the server it is done. */
  async stop(): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    this.set({ phase: "flushing", message: "Sending the last of the video" });
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    const rec = this.rec;

    if (rec && rec.state !== "inactive") rec.stop();
    // Give the final chunk and the file's finish marker a moment to queue.
    await sleep(500);
    const deadline = Date.now() + 40_000;

    while (this.queue.length > 0 && Date.now() < deadline) await sleep(300);
    try {
      if (this.token) {
        await datasetApi.finish(this.sessionId, this.token, { done: true });
      }
    } catch {
      /* the server closes the session by itself after a short grace */
    }
    this.finished = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    const el = this.preview();

    if (el) el.srcObject = null;
    this.set({ phase: "done", message: "Finished" });
  }
}
