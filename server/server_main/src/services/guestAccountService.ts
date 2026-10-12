import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import prisma from "../prisma";
import { log } from "../logger";

/**
 * Temporary kiosk accounts: a guest number and a PIN instead of the app.
 *
 * Asked for by the user on 2026-10-03 (docs/planning/19-kiosk-temp-account-
 * session-prompt.md) so a person whose phone is dead can still recycle and
 * charge. Decisions D1-D4 were answered the same day: a guest number plus a
 * 6-digit PIN; 3 days without a sign-in closes the account and its credits
 * are lost (30 until 2026-10-12, when the user shortened it); it can be claimed from the app or at the kiosk; there is no PIN
 * recovery.
 *
 * THIS IS NOT THE OLD GUEST MODE. That one gave every guest the same user row
 * (guest@kiosk.local), so credits went into a pool nobody could ever claim,
 * and it was removed on 2026-09-18. Here every "No PIN code yet?" creates a
 * NEW user row with its own balance in the normal ledger, and nothing is
 * shared between two guests.
 *
 * Security properties this file is responsible for, each a real bug somewhere
 * in this repo before:
 *  - number and PIN come from the server's CSPRNG, never from the browser;
 *  - the PIN is stored only as a bcrypt hash and is returned exactly once;
 *  - an unknown number, a wrong PIN and an expired account give the SAME
 *    answer, and take about the same time, so nobody can probe which numbers
 *    exist;
 *  - wrong PINs lock the NUMBER out (whether or not it exists), with the lock
 *    doubling each time, so one number cannot be worked through slowly;
 *  - a claim moves the balance and closes the account in one transaction, so
 *    two claims at once award once.
 */

/** A guest number is 5 digits; the PIN is 6 (D1). */
export const GUEST_NUMBER_MIN = 10_000;
export const GUEST_NUMBER_MAX = 99_999;
export const PIN_LENGTH = 6;

/** Unused for this long, the account closes and its credits are lost (D2). */
export const GUEST_EXPIRY_DAYS = 3;
export const GUEST_EXPIRY_MS = GUEST_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

/** Lower than passwords' 12: the person is standing at the screen waiting. */
const PIN_BCRYPT_COST = 10;

export type RandomInt = (min: number, maxExclusive: number) => number;

const cryptoRandomInt: RandomInt = (min, max) => crypto.randomInt(min, max);

/** A fresh guest number, as the 5-digit string a person types. */
export function generateGuestNumber(rand: RandomInt = cryptoRandomInt): string {
  return String(rand(GUEST_NUMBER_MIN, GUEST_NUMBER_MAX + 1));
}

/** A fresh PIN. Leading zeros are kept: "004213" is a valid 6-digit PIN. */
export function generatePin(rand: RandomInt = cryptoRandomInt): string {
  return String(rand(0, 10 ** PIN_LENGTH)).padStart(PIN_LENGTH, "0");
}

export const GUEST_NUMBER_RE = /^\d{5}$/;
export const PIN_RE = /^\d{6}$/;

export function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, PIN_BCRYPT_COST);
}

export function checkPin(pin: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pin, hash);
}

/**
 * Compared against when the number does not exist, so "unknown number" costs
 * the same bcrypt round as "wrong PIN" and the timing does not tell them apart.
 */
const DUMMY_PIN_HASH = bcrypt.hashSync("not-a-real-pin", PIN_BCRYPT_COST);

// ── Expiry ────────────────────────────────────────────────────────────────────

export function expiresAt(lastActiveAt: Date): Date {
  return new Date(lastActiveAt.getTime() + GUEST_EXPIRY_MS);
}

export function isExpired(lastActiveAt: Date, now: Date = new Date()): boolean {
  return now.getTime() >= expiresAt(lastActiveAt).getTime();
}

/** Oldest lastActiveAt still inside the window. */
export function activeCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - GUEST_EXPIRY_MS);
}

// ── Lockout ───────────────────────────────────────────────────────────────────
//
// Sized from what the screen does: a person who mistypes tries again two or
// three times. Five wrong PINs on one number lock that number for 15 minutes,
// and each further lockout doubles, up to a day. Against a targeted number
// that is ~30 guesses a day at most: under 0.01% of the PIN space in the 3 days
// the account can live. Separate from every other limiter in the API on purpose
// (copying the pairing or login limiter would copy their threat model too).

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_BASE_MS = 15 * 60 * 1000;
export const PIN_LOCK_MAX_MS = 24 * 60 * 60 * 1000;
/** A quiet number forgets its failures after this long, unless locked. */
export const PIN_FAIL_MEMORY_MS = 60 * 60 * 1000;

export interface PinFailState {
  fails: number;
  lockouts: number;
  lockedUntil: number;
  lastFailAt: number;
}

export const NO_FAILS: PinFailState = {
  fails: 0,
  lockouts: 0,
  lockedUntil: 0,
  lastFailAt: 0,
};

/** The lock for a guest NUMBER: 15 min, doubling with each lockout, up to a day. */
export function lockDurationMs(lockouts: number): number {
  return Math.min(PIN_LOCK_MAX_MS, PIN_LOCK_BASE_MS * 2 ** Math.max(0, lockouts - 1));
}

export interface LockPolicy {
  maxFails: number;
  lockMs: (lockouts: number) => number;
}

/** Per guest number: the policy above. */
export const NUMBER_POLICY: LockPolicy = { maxFails: PIN_MAX_FAILS, lockMs: lockDurationMs };

export function isLocked(s: PinFailState, now: number): boolean {
  return s.lockedUntil > now;
}

/**
 * The state after one more wrong PIN. Failures are forgotten after an hour of
 * quiet; lockouts are remembered for as long as the longest lock, so waiting
 * out one lock does not reset the doubling.
 */
export function registerFailure(
  s: PinFailState,
  now: number,
  policy: LockPolicy = NUMBER_POLICY,
): PinFailState {
  const fresh = now - s.lastFailAt > PIN_FAIL_MEMORY_MS && !isLocked(s, now);
  const fails = (fresh ? 0 : s.fails) + 1;
  const lockouts = now - s.lastFailAt > PIN_LOCK_MAX_MS ? 0 : s.lockouts;

  if (fails >= policy.maxFails) {
    const n = lockouts + 1;

    return { fails: 0, lockouts: n, lockedUntil: now + policy.lockMs(n), lastFailAt: now };
  }

  return { fails, lockouts, lockedUntil: s.lockedUntil, lastFailAt: now };
}

/** Keyed failure tracking - one per key kind (number, kiosk, IP, user). */
export class FailureTracker {
  private states = new Map<string, PinFailState>();

  constructor(private readonly policy: LockPolicy = NUMBER_POLICY) {
    setInterval(() => this.sweep(Date.now()), 10 * 60 * 1000).unref();
  }

  get(key: string): PinFailState {
    return this.states.get(key) ?? NO_FAILS;
  }

  /** Milliseconds this key stays locked, or 0. */
  locked(key: string, now = Date.now()): number {
    const s = this.get(key);

    return isLocked(s, now) ? s.lockedUntil - now : 0;
  }

  fail(key: string, now = Date.now()): void {
    this.states.set(key, registerFailure(this.get(key), now, this.policy));
  }

  reset(key: string): void {
    this.states.delete(key);
  }

  sweep(now: number): void {
    for (const [k, s] of this.states) {
      if (!isLocked(s, now) && now - s.lastFailAt > PIN_LOCK_MAX_MS) this.states.delete(k);
    }
  }

  /** Test seam only. */
  _clear(): void {
    this.states.clear();
  }
}

// ── Claim maths ───────────────────────────────────────────────────────────────

/**
 * What a claim moves: the whole balance, exactly. Balances are kept in half
 * points (creditService.roundToHalf) and halves are exact in binary floating
 * point, so moving the stored value leaves the guest at exactly 0 and adds
 * exactly that to the new account. Never negative.
 */
export function claimAmount(balance: number): number {
  return balance > 0 ? balance : 0;
}

// ── Database operations ──────────────────────────────────────────────────────

export interface CreatedGuest {
  userId: number;
  guestNumber: string;
  pin: string;
  lastActiveAt: Date;
}

const MAX_NUMBER_TRIES = 20;

/**
 * Make a new temporary account: a user row of its own, and its guest number
 * and PIN. Retries on the (rare) unique-number collision rather than checking
 * first, so two kiosks creating at the same instant cannot both get one.
 */
export async function createGuestAccount(kioskId: number): Promise<CreatedGuest> {
  const pin = generatePin();
  const pinHash = await hashPin(pin);

  for (let attempt = 0; attempt < MAX_NUMBER_TRIES; attempt++) {
    const guestNumber = generateGuestNumber();

    try {
      const user = await prisma.user.create({
        data: {
          name: `Guest ${guestNumber}`,
          // `.invalid` is reserved (RFC 2606): it can never receive mail and
          // never collides with a real address. The random part keeps it
          // unique after the number is freed and handed out again.
          email: `guest-${guestNumber}-${crypto.randomBytes(6).toString("hex")}@guest.invalid`,
          // Not a bcrypt hash, so no password can ever match it; /auth/login
          // also refuses guest accounts outright.
          passwordHash: "!guest-account-no-password",
          guestAccount: {
            create: {
              guestNumber,
              issuedNumber: guestNumber,
              pinHash,
              createdKioskId: kioskId,
            },
          },
        },
        include: { guestAccount: true },
      });

      return {
        userId: user.id,
        guestNumber,
        pin,
        lastActiveAt: user.guestAccount!.lastActiveAt,
      };
    } catch (err) {
      const collided =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

      if (!collided) throw err;
    }
  }

  throw new Error("could not find a free guest number");
}

export type VerifyResult =
  | { ok: true; userId: number; guestAccountId: number; lastActiveAt: Date }
  | { ok: false };

/**
 * Check a number and PIN. Unknown, wrong and expired are one answer, and all
 * three cost a bcrypt comparison. Lockouts are the caller's job.
 */
export async function verifyGuest(
  guestNumber: string,
  pin: string,
  now: Date = new Date(),
): Promise<VerifyResult> {
  const g = await prisma.guestAccount.findUnique({ where: { guestNumber } });
  const match = await checkPin(pin, g?.pinHash ?? DUMMY_PIN_HASH);

  if (!g || !match || g.status !== "active" || isExpired(g.lastActiveAt, now)) {
    return { ok: false };
  }

  return { ok: true, userId: g.userId, guestAccountId: g.id, lastActiveAt: g.lastActiveAt };
}

/** A sign-in counts as activity: the 3 days start again. */
export async function touchGuest(guestAccountId: number, now: Date = new Date()) {
  await prisma.guestAccount.update({
    where: { id: guestAccountId },
    data: { lastActiveAt: now },
  });

  return now;
}

/** The guest account behind a user, if that user is one. */
export function guestOf(userId: number) {
  return prisma.guestAccount.findUnique({ where: { userId } });
}

export type ClaimResult =
  | { ok: true; moved: number; newBalance: number; guestNumber: string }
  | { ok: false; reason: "not_active" | "same_account" };

/**
 * Move a guest account's whole balance to a registered account and close the
 * guest account - once.
 *
 * One transaction: the conditional status update is the claim itself (as
 * resolveBin does for deposits): of two claims at once, MySQL lets the second
 * update see the first one's committed "claimed" and match nothing. The guest
 * row is then locked FOR UPDATE before its balance is read, so a deposit
 * landing on the guest mid-claim waits for the claim instead of being left
 * behind on a closed account. Both sides go into the ledger, refType
 * "guest_claim", each pointing at the other user.
 */
export async function claimGuest(
  guestAccountId: number,
  targetUserId: number,
  now: Date = new Date(),
): Promise<ClaimResult> {
  return prisma.$transaction(async (tx) => {
    const g = await tx.guestAccount.findUnique({ where: { id: guestAccountId } });

    if (!g) return { ok: false, reason: "not_active" } as const;
    if (g.userId === targetUserId) return { ok: false, reason: "same_account" } as const;

    const closed = await tx.guestAccount.updateMany({
      where: { id: g.id, status: "active", lastActiveAt: { gt: activeCutoff(now) } },
      data: {
        status: "claimed",
        closedAt: now,
        claimedByUserId: targetUserId,
        guestNumber: null,
      },
    });

    if (closed.count !== 1) return { ok: false, reason: "not_active" } as const;

    const [row] = await tx.$queryRaw<Array<{ credit_balance: number }>>`
      SELECT credit_balance FROM users WHERE id = ${g.userId} FOR UPDATE`;
    const moved = claimAmount(Number(row?.credit_balance ?? 0));
    let newBalance: number;

    if (moved > 0) {
      const guestUser = await tx.user.update({
        where: { id: g.userId },
        data: { creditBalance: { decrement: moved } },
      });

      await tx.creditTransaction.create({
        data: {
          userId: g.userId,
          type: "SPEND",
          amount: moved,
          balanceAfter: guestUser.creditBalance,
          refType: "guest_claim",
          refId: targetUserId,
        },
      });
      const target = await tx.user.update({
        where: { id: targetUserId },
        data: { creditBalance: { increment: moved } },
      });

      await tx.creditTransaction.create({
        data: {
          userId: targetUserId,
          type: "EARN",
          amount: moved,
          balanceAfter: target.creditBalance,
          refType: "guest_claim",
          refId: g.userId,
        },
      });
      newBalance = target.creditBalance;
    } else {
      newBalance = (await tx.user.findUniqueOrThrow({ where: { id: targetUserId } }))
        .creditBalance;
    }

    await tx.guestAccount.update({
      where: { id: g.id },
      data: { closedCredits: moved },
    });
    // The account is closed, so any screen still signed in to it is too: its
    // kiosk token dies with these sessions (middleware/auth.ts).
    await tx.kioskSession.updateMany({
      where: { userId: g.userId, endedAt: null },
      data: { endedAt: now },
    });

    return { ok: true, moved, newBalance, guestNumber: g.issuedNumber } as const;
  });
}

/**
 * Close every account unused for GUEST_EXPIRY_DAYS (3) days (D2): the balance is forfeited and
 * written to the ledger as a SPEND, so the books still add up, and the number
 * is freed. Each account is closed by its own conditional update, so a sign-in
 * racing the sweep either wins (and the account lives) or loses (and is told
 * the number and PIN don't match), never both.
 */
export async function expireGuestAccounts(now: Date = new Date()): Promise<number> {
  const cutoff = activeCutoff(now);
  const stale = await prisma.guestAccount.findMany({
    where: { status: "active", lastActiveAt: { lte: cutoff } },
    select: { id: true },
  });
  let closedCount = 0;

  for (const { id } of stale) {
    const done = await prisma.$transaction(async (tx) => {
      const g = await tx.guestAccount.findUnique({ where: { id } });
      const closed = await tx.guestAccount.updateMany({
        where: { id, status: "active", lastActiveAt: { lte: cutoff } },
        data: { status: "expired", closedAt: now, guestNumber: null },
      });

      if (!g || closed.count !== 1) return false;

      const [row] = await tx.$queryRaw<Array<{ credit_balance: number }>>`
        SELECT credit_balance FROM users WHERE id = ${g.userId} FOR UPDATE`;
      const lost = claimAmount(Number(row?.credit_balance ?? 0));

      if (lost > 0) {
        const u = await tx.user.update({
          where: { id: g.userId },
          data: { creditBalance: { decrement: lost } },
        });

        await tx.creditTransaction.create({
          data: {
            userId: g.userId,
            type: "SPEND",
            amount: lost,
            balanceAfter: u.creditBalance,
            refType: "guest_expired",
            refId: g.id,
          },
        });
      }
      await tx.guestAccount.update({ where: { id }, data: { closedCredits: lost } });
      await tx.kioskSession.updateMany({
        where: { userId: g.userId, endedAt: null },
        data: { endedAt: now },
      });
      log.auth(`GUEST #${g.issuedNumber} expired — ${lost} credits forfeited`);

      return true;
    });

    if (done) closedCount++;
  }

  return closedCount;
}

export function startGuestExpirySweep(intervalMs = 60 * 60 * 1000): void {
  const run = () =>
    expireGuestAccounts().catch((err) =>
      log.error("Guest", `Expiry sweep failed: ${err}`),
    );

  void run();
  setInterval(run, intervalMs).unref();
  log.startup(`Guest-account expiry sweep running every ${intervalMs / 60000} min`);
}

// ── Claim at the kiosk (D3) ──────────────────────────────────────────────────
//
// A guest at the kiosk taps "Save to my app" and pairs their phone. The new
// kiosk session that pairing creates carries an OFFER: the guest's account,
// for ten minutes. The offer exists only because the guest proved the PIN to
// sign in, and it can only be taken by the kiosk token of the session the
// phone created - so it needs both people's proof, which is the point.
// In memory, like pairing codes: short-lived, and a restart only means the
// person claims from the app instead.

export const OFFER_TTL_MS = 10 * 60 * 1000;

const offers = new Map<number, { guestUserId: number; expiresAt: number }>();

export function putClaimOffer(sessionId: number, guestUserId: number, now = Date.now()) {
  for (const [k, o] of offers) if (o.expiresAt <= now) offers.delete(k);
  offers.set(sessionId, { guestUserId, expiresAt: now + OFFER_TTL_MS });
}

/** Take (and destroy) the offer for a kiosk session. */
export function takeClaimOffer(sessionId: number, now = Date.now()): number | null {
  const o = offers.get(sessionId);

  offers.delete(sessionId);

  return o && o.expiresAt > now ? o.guestUserId : null;
}

/** Test seam only. */
export function _resetOffers() {
  offers.clear();
}
