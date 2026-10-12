import { Router, Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import prisma from "../prisma";
import { config } from "../config";
import { requireAuth } from "../middleware/auth";
import { guestCreateRateLimit } from "../middleware/rateLimit";
import {
  FailureTracker,
  GUEST_EXPIRY_DAYS,
  GUEST_NUMBER_RE,
  NUMBER_POLICY,
  PIN_RE,
  claimGuest,
  createGuestAccount,
  expiresAt,
  guestOf,
  takeClaimOffer,
  touchGuest,
  verifyGuest,
} from "../services/guestAccountService";
import { isDatasetActive } from "../services/datasetService";
import { log } from "../logger";
import { AuthRequest } from "../types";

/**
 * Temporary kiosk accounts (prompt 19, user 2026-10-03). See
 * services/guestAccountService.ts for what this is and is NOT (it is not the
 * old shared guest mode: every account here is one person's own).
 *
 *   POST /api/guest/create       kiosk: a NEW account, number + PIN shown once
 *   POST /api/guest/sign-in      kiosk: number + PIN -> a kiosk token
 *   POST /api/guest/claim        app:   number + PIN -> balance moved, closed
 *   POST /api/guest/claim-offer  kiosk: after a guest paired the app (D3)
 *
 * Sign-in and create hand the screen a KIOSK token, the same kind /qr-status
 * signs: bound to its kiosk session (`ksid`), never admin, 30 minutes. It dies
 * when the visit ends through leaveToStart().
 *
 * Neither ends other open sessions on the kiosk, unlike /qr-link. That one
 * needs a code read off the screen, so only someone standing there can use
 * it; these two are public, and ending sessions here would let anyone on the
 * internet sign out whoever is at the machine. The screen's own K2 guard
 * already ends any visit it finds when /auth is shown.
 */

const router = Router();

// Wrong-PIN lockouts. Per NUMBER (whether or not the number exists, so a
// lockout never confirms one does), escalating; per kiosk and per IP, a flat
// budget sized for a few people mistyping in a row. Separate instances from
// every other limiter on purpose.
const FLAT_15_MIN = { maxFails: 20, lockMs: () => 15 * 60 * 1000 };

const numberFails = new FailureTracker(NUMBER_POLICY);
const kioskFails = new FailureTracker(FLAT_15_MIN);
const ipFails = new FailureTracker(FLAT_15_MIN);
// The app's claim screen: one account typing numbers it does not own.
const userFails = new FailureTracker({ maxFails: 10, lockMs: () => 15 * 60 * 1000 });

/** Test seam only. */
export function _resetGuestLockouts() {
  for (const t of [numberFails, kioskFails, ipFails, userFails]) t._clear();
}

/** The kiosk is out of service for dataset gathering (admin console). */
const DATASET_MODE = {
  error: "dataset_mode",
  message: "This kiosk is collecting training data right now. Please come back soon.",
};

/** The single answer for unknown, wrong and expired (prompt 19). */
const NO_MATCH = { error: "no_match", message: "That number and PIN don't match." };

function tooMany(res: Response, ms: number) {
  res.status(429).json({
    error: "too_many_tries",
    message: "Too many tries. Please wait before trying again.",
    retry_after_seconds: Math.ceil(ms / 1000),
  });
}

function kioskToken(userId: number, sessionId: number) {
  return jwt.sign(
    { sub: userId.toString(), isAdmin: false, ksid: sessionId },
    config.JWT_SECRET,
    { expiresIn: config.KIOSK_TOKEN_EXPIRES_IN } as jwt.SignOptions,
  );
}

async function kioskExists(kioskId: number) {
  return (await prisma.kiosk.findUnique({ where: { id: kioskId } })) !== null;
}

function guestUserJson(
  user: { id: number; name: string; creditBalance: number },
  guestNumber: string,
  lastActiveAt: Date,
) {
  return {
    id: user.id,
    name: user.name,
    credit_balance: user.creditBalance,
    is_admin: false,
    is_guest: true,
    guest_number: guestNumber,
    guest_expires_at: expiresAt(lastActiveAt).toISOString(),
  };
}

const kioskBody = z.object({ kiosk_id: z.number().int().positive() });
const signInBody = z.object({
  kiosk_id: z.number().int().positive(),
  guest_number: z.string().regex(GUEST_NUMBER_RE),
  pin: z.string().regex(PIN_RE),
});
const claimBody = z.object({
  guest_number: z.string().regex(GUEST_NUMBER_RE),
  pin: z.string().regex(PIN_RE),
});

// POST /create
router.post(
  "/create",
  guestCreateRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { kiosk_id } = kioskBody.parse(req.body);

      if (isDatasetActive(kiosk_id)) {
        res.status(503).json(DATASET_MODE);
        return;
      }

      if (!(await kioskExists(kiosk_id))) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      const g = await createGuestAccount(kiosk_id);
      const session = await prisma.kioskSession.create({
        data: { userId: g.userId, kioskId: kiosk_id },
      });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: g.userId } });

      log.auth(`GUEST CREATE — #${g.guestNumber} user #${g.userId} kiosk #${kiosk_id} session #${session.id}`);

      // The PIN leaves the server this once. Nothing may cache the response.
      res.set("Cache-Control", "no-store");
      res.status(201).json({
        access_token: kioskToken(g.userId, session.id),
        session_id: session.id,
        guest_number: g.guestNumber,
        pin: g.pin,
        expiry_days: GUEST_EXPIRY_DAYS,
        user: guestUserJson(user, g.guestNumber, g.lastActiveAt),
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /sign-in
router.post(
  "/sign-in",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = signInBody.parse(req.body);
      const ip = req.ip ?? "?";
      if (isDatasetActive(body.kiosk_id)) {
        res.status(503).json(DATASET_MODE);
        return;
      }

      const kiosk = String(body.kiosk_id);
      const lockedMs = Math.max(
        numberFails.locked(body.guest_number),
        kioskFails.locked(kiosk),
        ipFails.locked(ip),
      );

      // Refused before the PIN is even checked: a right guess during a lock
      // must not get through.
      if (lockedMs > 0) {
        log.authWarn(`GUEST SIGN-IN locked — #${body.guest_number} kiosk #${kiosk} ip=${ip}`);
        tooMany(res, lockedMs);
        return;
      }
      if (!(await kioskExists(body.kiosk_id))) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      const v = await verifyGuest(body.guest_number, body.pin);

      if (!v.ok) {
        numberFails.fail(body.guest_number);
        kioskFails.fail(kiosk);
        ipFails.fail(ip);
        log.authWarn(`GUEST SIGN-IN no match — #${body.guest_number} kiosk #${kiosk}`);
        res.status(401).json(NO_MATCH);
        return;
      }

      numberFails.reset(body.guest_number);
      const lastActiveAt = await touchGuest(v.guestAccountId);
      const session = await prisma.kioskSession.create({
        data: { userId: v.userId, kioskId: body.kiosk_id },
      });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: v.userId } });

      log.auth(`GUEST SIGN-IN — #${body.guest_number} user #${v.userId} session #${session.id}`);
      res.json({
        access_token: kioskToken(v.userId, session.id),
        session_id: session.id,
        user: guestUserJson(user, body.guest_number, lastActiveAt),
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /claim - from the app, typing the number and PIN (D3)
router.post(
  "/claim",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = claimBody.parse(req.body);
      const userKey = String(req.userId);
      const lockedMs = Math.max(
        numberFails.locked(body.guest_number),
        userFails.locked(userKey),
      );

      if (lockedMs > 0) {
        tooMany(res, lockedMs);
        return;
      }
      // A guest cannot receive another guest's credits: that would rebuild a
      // pool out of temporary accounts, which is exactly what this replaced.
      if (await guestOf(req.userId!)) {
        res.status(403).json({ error: "guest accounts cannot save other guest accounts" });
        return;
      }

      const v = await verifyGuest(body.guest_number, body.pin);

      if (!v.ok) {
        numberFails.fail(body.guest_number);
        userFails.fail(userKey);
        log.authWarn(`GUEST CLAIM no match — #${body.guest_number} by user #${req.userId}`);
        res.status(401).json(NO_MATCH);
        return;
      }
      numberFails.reset(body.guest_number);

      const r = await claimGuest(v.guestAccountId, req.userId!);

      if (!r.ok) {
        // Only someone holding the right PIN gets here: a second claim that
        // lost the race to the first.
        res.status(409).json({ error: "already_saved", message: "That guest account was already saved." });
        return;
      }

      log.auth(`GUEST CLAIM — #${r.guestNumber} → user #${req.userId}, ${r.moved} credits`);
      res.json({ moved: r.moved, new_balance: r.newBalance, guest_number: r.guestNumber });
    } catch (err) {
      next(err);
    }
  },
);

// POST /claim-offer - at the kiosk, after a signed-in guest paired the app (D3)
router.post(
  "/claim-offer",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (req.kioskSessionId === undefined) {
        res.status(403).json({ error: "kiosk sessions only" });
        return;
      }

      const guestUserId = takeClaimOffer(req.kioskSessionId);
      const g = guestUserId === null ? null : await guestOf(guestUserId);

      if (!g) {
        res.status(404).json({ error: "no_offer", message: "There is nothing to save any more." });
        return;
      }

      const r = await claimGuest(g.id, req.userId!);

      if (!r.ok) {
        res.status(409).json({ error: "already_saved", message: "That guest account was already saved." });
        return;
      }

      log.auth(`GUEST CLAIM (kiosk) — #${r.guestNumber} → user #${req.userId}, ${r.moved} credits`);
      res.json({ moved: r.moved, new_balance: r.newBalance, guest_number: r.guestNumber });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
