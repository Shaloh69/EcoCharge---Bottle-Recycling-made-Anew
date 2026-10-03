import { Request, Response, NextFunction } from "express";
import prisma from "../prisma";
import { log } from "../logger";

// In-memory sliding-window rate limiting, keyed by client IP.
// Single-instance deployment (self-hosted), so no shared store is needed.
// Guest traffic is the abuse surface: self-hosting removes the managed
// platform's implicit mitigation. (The shared guest account this first
// described was removed 2026-09-18; temporary accounts since 2026-10-03 are
// one per person, see guestCreateRateLimit below.)

interface Window {
  timestamps: number[];
}

function makeLimiter(windowMs: number, max: number) {
  const buckets = new Map<string, Window>();

  // Periodic cleanup so idle IPs don't accumulate forever
  setInterval(
    () => {
      const cutoff = Date.now() - windowMs;
      for (const [ip, w] of buckets) {
        w.timestamps = w.timestamps.filter((t) => t > cutoff);
        if (w.timestamps.length === 0) buckets.delete(ip);
      }
    },
    5 * 60 * 1000,
  ).unref();

  return (ip: string): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    let w = buckets.get(ip);
    if (!w) {
      w = { timestamps: [] };
      buckets.set(ip, w);
    }
    w.timestamps = w.timestamps.filter((t) => t > cutoff);
    if (w.timestamps.length >= max) return false;
    w.timestamps.push(now);
    return true;
  };
}

const GUEST_ACTION_WINDOW_MS = 15 * 60 * 1000;
const GUEST_ACTION_MAX = 30; // deposits/charging-starts per IP per window
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX = 10; // login attempts per IP per window

const allowGuestAction = makeLimiter(GUEST_ACTION_WINDOW_MS, GUEST_ACTION_MAX);
const allowLogin = makeLimiter(LOGIN_WINDOW_MS, LOGIN_MAX);

// ── Kiosk pairing ─────────────────────────────────────────────────────────────
// Budgets sized from what the kiosk ACTUALLY does, not copied from another
// limiter. The first attempt reused the old guest-session limiter (5 per 15
// min, removed with guest mode) on the
// polling endpoint, which the kiosk hits every 2 s - pairing would never have
// completed.
const PAIRING_WINDOW_MS = 15 * 60 * 1000;
// 2 s polling is 450 requests per window; double it so a slow page or a second
// tab cannot lock a real person out mid-scan.
const PAIRING_POLL_MAX = 900;
// A kiosk needs a fresh code every PAIRING_TTL_MS (3 min) plus the odd reload.
const PAIRING_START_MAX = 60;

const allowPairingPoll = makeLimiter(PAIRING_WINDOW_MS, PAIRING_POLL_MAX);
const allowPairingStart = makeLimiter(PAIRING_WINDOW_MS, PAIRING_START_MAX);

/** Throttles minting pairing codes. */
export function pairingStartRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? "?";

  if (!allowPairingStart(ip)) {
    log.authWarn(`Pairing-code rate limit hit — ip=${ip}`);
    res.status(429).json({ error: "too many pairing codes, try again shortly" });
    return;
  }
  next();
}

/**
 * Throttles the kiosk's poll. The endpoint returns an access token to whoever
 * presents a claimed code, so it must not be pollable without limit - but the
 * real protection is the 128-bit code, not this number.
 */
export function pairingPollRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? "?";

  if (!allowPairingPoll(ip)) {
    log.authWarn(`Pairing-poll rate limit hit — ip=${ip}`);
    res.status(429).json({ error: "too many requests" });
    return;
  }
  next();
}

// ── Temporary guest accounts (prompt 19, 2026-10-03) ─────────────────────────
// Creating one is public (the kiosk screen has no credentials), so it is
// throttled per IP AND per kiosk. Sized from the screen: a person reads and
// writes down a new number and PIN, so a visit that creates one takes well
// over a minute - at most ~15 in 15 minutes at one kiosk. Doubled, as for
// pairing, so a busy queue is never refused. Wrong PINs are a separate,
// escalating lockout (routes/guest.ts), not a request budget.
const GUEST_CREATE_WINDOW_MS = 15 * 60 * 1000;
const GUEST_CREATE_MAX = 30;

const allowGuestCreateIp = makeLimiter(GUEST_CREATE_WINDOW_MS, GUEST_CREATE_MAX);
const allowGuestCreateKiosk = makeLimiter(GUEST_CREATE_WINDOW_MS, GUEST_CREATE_MAX);

export function guestCreateRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? "?";
  const kiosk = String((req.body as { kiosk_id?: unknown } | undefined)?.kiosk_id ?? "?");

  if (!allowGuestCreateIp(ip) || !allowGuestCreateKiosk(kiosk)) {
    log.authWarn(`Guest-create rate limit hit — ip=${ip} kiosk=${kiosk}`);
    res.status(429).json({ error: "too many new guest accounts, try again shortly" });
    return;
  }
  next();
}

// Express middleware for POST /api/auth/login — the admin console's login
// endpoint has real write-access behind it (credits, kiosk commands), and
// once the console sits behind a public Cloudflare tunnel this endpoint is
// reachable from the whole internet, not just the tailnet. Without this,
// there was no brute-force mitigation on admin credentials at all.
export function loginRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const ip = req.ip ?? "?";
  if (!allowLogin(ip)) {
    log.authWarn(`Login rate limit hit — ip=${ip}`);
    res.status(429).json({ error: "too many login attempts, try again later" });
    return;
  }
  next();
}

// POST /api/auth/guest and its 5-per-IP limiter were removed 2026-09-18 with
// guest mode itself. Starting a session now means minting a pairing code, so
// pairingStartRateLimit above is the control that replaced it.

// The shared guest account id, cached after first lookup.
let _guestUserId: number | null = null;

export async function isGuestUser(userId: number): Promise<boolean> {
  if (_guestUserId !== null) return userId === _guestUserId;
  const guest = await prisma.user.findUnique({
    where: { email: "guest@kiosk.local" },
    select: { id: true },
  });
  if (!guest) return false;
  _guestUserId = guest.id;
  return userId === _guestUserId;
}

// Per-IP limit on guest deposits / charging starts. Returns true if the
// request may proceed (always true for registered users).
export async function guestActionAllowed(
  userId: number,
  ip: string,
): Promise<boolean> {
  if (!(await isGuestUser(userId))) return true;
  return allowGuestAction(ip);
}
