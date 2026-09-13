import { Response } from "express";
import { log } from "../logger";

const adminClients = new Set<Response>();
const kioskClients = new Map<string, Set<Response>>();

// ── Long-poll event channels ─────────────────────────────────────────────────
// Why these exist (found 2026-09-13): **Cloudflare Quick Tunnels do not support
// Server-Sent Events** — stated in Cloudflare's own TryCloudflare docs, and
// measured here: the same kiosk stream delivered 4 events in 14 s via
// localhost and ZERO bytes in 70 s through the tunnel, with headers arriving
// instantly. Every browser client reaches this API through a quick tunnel, so
// the admin dashboard's live telemetry and — worse — the kiosk deposit flow's
// bottleAtEntrance / bottleInBin events had never actually arrived in
// production. Every deposit through the public URL would have hit the 12 s
// bin-confirmation timeout and awarded nothing.
//
// Long-polling is ordinary request/response, which quick tunnels proxy fine.
// Every broadcast is also appended to a small per-channel buffer with a
// sequence number; clients ask "anything after N?" and the request is held
// open until an event arrives or HOLD_MS passes. SSE is kept for any client
// that reaches the API directly (localhost / tailnet).
const EVENT_BUFFER = 100;
export const LONG_POLL_HOLD_MS = 25_000; // well under Cloudflare's 100 s cap

interface StampedEvent {
  seq: number;
  data: object;
}

export class EventChannel {
  seq = 0;
  private buf: StampedEvent[] = [];
  private waiters = new Set<() => void>();
  /** Wall-clock ms of the most recent poll, so "nobody listening" is honest. */
  lastPollAt = 0;

  push(data: object): void {
    this.seq += 1;
    this.buf.push({ seq: this.seq, data });
    if (this.buf.length > EVENT_BUFFER) this.buf.shift();
    const woken = [...this.waiters];
    this.waiters.clear();
    woken.forEach((w) => w());
  }

  /**
   * `reset` means the client cannot be caught up from the buffer and needs a
   * fresh snapshot instead: a first poll (after < 0), an API restart (the
   * client's seq is ahead of ours), or a client so far behind that events
   * have already rolled out of the buffer.
   */
  collect(after: number): { seq: number; events: object[]; reset: boolean } {
    const oldest = this.buf[0]?.seq ?? this.seq + 1;
    const reset = after < 0 || after > this.seq || after < oldest - 1;
    const events = reset
      ? []
      : this.buf.filter((e) => e.seq > after).map((e) => e.data);

    return { seq: this.seq, events, reset };
  }

  /** Resolve at once if there is something to send, else hold until there is. */
  wait(
    after: number,
    onClientGone: (cleanup: () => void) => void,
    holdMs = LONG_POLL_HOLD_MS,
  ): Promise<{ seq: number; events: object[]; reset: boolean }> {
    this.lastPollAt = Date.now();
    const now = this.collect(after);

    if (now.reset || now.events.length > 0) return Promise.resolve(now);

    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        this.lastPollAt = Date.now();
        resolve(this.collect(after));
      };
      const timer = setTimeout(done, holdMs);

      this.waiters.add(done);
      onClientGone(() => {
        clearTimeout(timer);
        this.waiters.delete(done);
      });
    });
  }
}

export const adminEvents = new EventChannel();

/**
 * One channel per kiosk, used only to WAKE a waiting device poll.
 *
 * The kiosk bridge used to ask for commands every 2 s, so pressing Activate in
 * the console waited up to 2 s before the relay even heard about it. Now the
 * bridge holds one request open and this releases it the instant a command is
 * queued: faster AND far fewer requests. The payload is irrelevant - the
 * bridge re-reads the real queue from the database when it wakes.
 */
const deviceWake = new Map<string, EventChannel>();

export function deviceWakeChannel(kioskId: number | string): EventChannel {
  const key = String(kioskId);
  let ch = deviceWake.get(key);
  if (!ch) {
    ch = new EventChannel();
    deviceWake.set(key, ch);
  }
  return ch;
}
const kioskEventChannels = new Map<string, EventChannel>();

export function kioskEvents(kioskId: string): EventChannel {
  let ch = kioskEventChannels.get(kioskId);
  if (!ch) {
    ch = new EventChannel();
    kioskEventChannels.set(kioskId, ch);
  }
  return ch;
}

export function addAdminClient(res: Response): void {
  adminClients.add(res);
  res.on("close", () => {
    adminClients.delete(res);
  });
}

export function addKioskClient(kioskId: string, res: Response): void {
  if (!kioskClients.has(kioskId)) kioskClients.set(kioskId, new Set());
  kioskClients.get(kioskId)!.add(res);
  res.on("close", () => {
    kioskClients.get(kioskId)?.delete(res);
  });
}

export function broadcastToAdmin(data: object): void {
  adminEvents.push(data);
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  adminClients.forEach((res) => {
    try {
      res.write(payload);
    } catch {
      adminClients.delete(res);
    }
  });
}

export function broadcastToKiosk(kioskId: string, data: object): void {
  const channel = kioskEvents(kioskId);
  channel.push(data);
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  const clients = kioskClients.get(kioskId);
  const count = clients?.size ?? 0;
  const type = (data as { type?: string }).type ?? "unknown";
  // A poller is "listening" if it polled recently; a held poll refreshes this
  // when it returns, and a poll never waits longer than the hold time.
  const polling = Date.now() - channel.lastPollAt < LONG_POLL_HOLD_MS + 10_000;

  log.kiosk(
    `[Stage 6] broadcast → kiosk #${kioskId} | type=${type} sse=${count} polling=${polling ? "yes" : "no"} | ${JSON.stringify(data).slice(0, 120)}`,
  );

  if (count === 0 && !polling) {
    log.kioskWarn(
      `[Stage 6] No clients listening for kiosk #${kioskId} (no SSE, no recent poll) — kiosk web may miss this event`,
    );
  }

  clients?.forEach((res) => {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  });
}

export function sseHeaders(res: Response): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
}
