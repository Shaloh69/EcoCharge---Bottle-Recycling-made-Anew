import crypto from "crypto";

/**
 * Pairing a phone to a kiosk by QR code.
 *
 * Replaces guest mode (user decision, 2026-09-18). A person now starts a
 * session by scanning the code on the kiosk screen with the EcoCharge app, so
 * every deposit and every charge belongs to a real account. Guest credits used
 * to go to a shared pool and were effectively discarded.
 *
 * The flow, and who does what:
 *   1. kiosk  POST /api/kiosk/:id/pair        -> a one-time code, shown as a QR
 *   2. phone  POST /api/auth/pair/:code       -> the signed-in app claims it
 *   3. kiosk  GET  /api/kiosk/pair/:code      -> collects the session, ONCE
 *
 * Why the codes live in memory rather than the database: they are valid for
 * three minutes and are useless afterwards, so persisting them would add a
 * migration and a cleanup job to store something that is garbage by the time
 * anyone could read it. An API restart simply invalidates the codes on screen,
 * and the kiosk asks for a new one.
 *
 * Security properties this file is responsible for:
 *   - A code is 128 bits of CSPRNG output, because collecting it hands over a
 *     login. Guessing is not a realistic attack at that size.
 *   - A claimed code is handed to the kiosk EXACTLY ONCE and then destroyed,
 *     so a code shoulder-surfed off the screen cannot be replayed afterwards.
 *   - Codes expire, so an abandoned screen stops being a way in.
 */

/** How long a code shown on screen stays valid. */
export const PAIRING_TTL_MS = 3 * 60 * 1000;

/** Most codes a single kiosk may have outstanding, so a loop cannot grow memory without bound. */
export const MAX_PENDING_PER_KIOSK = 20;

type Pairing = {
  code: string;
  kioskId: number;
  expiresAt: number;
  /** Set when the phone claims it; until then the kiosk waits. */
  userId?: number;
  /** The kiosk-session row created at claim time, handed to the kiosk. */
  sessionId?: number;
  /**
   * Set when a signed-in temporary (guest) account minted the code to save
   * itself to the app (D3, 2026-10-03). The kiosk then offers the move.
   */
  guestUserId?: number;
};

const pairings = new Map<string, Pairing>();

function sweep(now: number) {
  for (const [code, p] of pairings) {
    if (p.expiresAt <= now) pairings.delete(code);
  }
}

export type PairStatus =
  | { status: "pending"; expiresAt: number }
  | { status: "claimed"; userId: number; sessionId: number; guestUserId?: number }
  | { status: "unknown" };

/** Create a code for a kiosk to display. */
export function startPairing(
  kioskId: number,
  now = Date.now(),
  guestUserId?: number,
): { code: string; expiresAt: number } {
  sweep(now);

  const mine = [...pairings.values()].filter((p) => p.kioskId === kioskId);

  if (mine.length >= MAX_PENDING_PER_KIOSK) {
    // Drop this kiosk's oldest rather than refusing: the screen in front of a
    // real person must always be able to show a working code.
    mine.sort((a, b) => a.expiresAt - b.expiresAt);
    pairings.delete(mine[0].code);
  }

  const code = crypto.randomBytes(16).toString("hex");
  const expiresAt = now + PAIRING_TTL_MS;

  pairings.set(code, { code, kioskId, expiresAt, guestUserId });

  return { code, expiresAt };
}

/** The signed-in app claims a code. Returns the kiosk it belongs to. */
export function claimPairing(
  code: string,
  userId: number,
  sessionId: number,
  now = Date.now(),
): { ok: true; kioskId: number } | { ok: false; reason: "unknown" | "already_claimed" } {
  sweep(now);

  // An expired code reads as "unknown", deliberately and unavoidably: sweep()
  // has already removed it, and reporting "expired" separately would confirm
  // that a code once existed. There is no "expired" reason for that reason -
  // the caller's action is the same either way, ask the kiosk for a new code.
  const p = pairings.get(code);

  if (!p) return { ok: false, reason: "unknown" };
  // Claiming twice would let a second phone take over a kiosk someone is
  // already standing at.
  if (p.userId !== undefined) return { ok: false, reason: "already_claimed" };

  p.userId = userId;
  p.sessionId = sessionId;

  return { ok: true, kioskId: p.kioskId };
}

/**
 * The kiosk collects the result. A claimed code is returned ONCE and destroyed;
 * a pending one is left alone so the kiosk can keep asking.
 */
export function consumePairing(code: string, now = Date.now()): PairStatus {
  sweep(now);

  const p = pairings.get(code);

  if (!p) return { status: "unknown" };
  if (p.userId === undefined) return { status: "pending", expiresAt: p.expiresAt };

  pairings.delete(code);

  return {
    status: "claimed",
    userId: p.userId,
    sessionId: p.sessionId!,
    guestUserId: p.guestUserId,
  };
}

/** Which kiosk a code belongs to, without consuming or claiming it. */
export function pairingKiosk(code: string, now = Date.now()): number | null {
  sweep(now);

  return pairings.get(code)?.kioskId ?? null;
}

/** Test seam only. */
export function _resetPairings() {
  pairings.clear();
}

/** Test seam only. */
export function _pendingCount() {
  return pairings.size;
}
