import { Router, Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import prisma from "../prisma";
import { kioskSessionOpen, requireAuth } from "../middleware/auth";
import {
  guestActionAllowed,
  pairingPollRateLimit,
  pairingStartRateLimit,
} from "../middleware/rateLimit";
import { config } from "../config";
import { creditsForVolume, awardCredits, creditTiers } from "../services/creditService";
import { getSettings, SETTING_DEFAULTS } from "../services/settingsService";
import { binThresholds } from "../services/binLevelService";
import {
  DEVICE_CLASS_LABEL,
  classifyWatts,
  isTrusted,
  policyFromSettings,
  remainingSeconds as meterRemaining,
  type DeviceClass,
} from "../services/loadMeteringService";
import { queueCommand } from "../services/commandService";
import {
  claimPairing,
  consumePairing,
  pairingKiosk,
  startPairing,
} from "../services/pairingService";
import { pairingUrl } from "../services/pairingUrl";
import {
  guestOf,
  isExpired,
  putClaimOffer,
} from "../services/guestAccountService";
import {
  addKioskClient,
  kioskEvents,
  sseHeaders,
} from "../services/sseService";
import { isDatasetActive } from "../services/datasetService";
import { log } from "../logger";
import { AuthRequest } from "../types";

const router = Router();


// Port status helper (reused by SSE and REST)
async function getPortStatus(kioskId: number) {
  const latest = await prisma.deviceTelemetry.findFirst({
    where: { kioskId },
    orderBy: { timestamp: "desc" },
  });

  let ports: Array<{
    port?: number;
    voltage?: number;
    current?: number;
    watts?: number;
    relay_on?: boolean;
  }> = [];
  if (latest?.portData) {
    try {
      ports = JSON.parse(latest.portData);
    } catch {
      ports = [];
    }
  }

  const policy = policyFromSettings(await getSettings());
  const now = new Date();

  const results = [];
  for (let portNumber = 1; portNumber <= 4; portNumber++) {
    // By port number when the frame carries one; array position only as a
    // fallback for rows stored before 2026-09-11.
    const portData =
      ports.find((p) => p.port === portNumber) ?? ports[portNumber - 1] ?? {};
    const activeSession = await prisma.chargingSession.findFirst({
      where: { kioskId, portNumber, status: "active" },
    });

    // Real power when the firmware measured it (rev 5.1.0+). V x I is kept
    // only as a display fallback: it overstates a charger's draw by ~2x at
    // typical power factors and is never used for enforcement.
    const measured = typeof portData.watts === "number";
    const watts = measured
      ? (portData.watts as number)
      : (portData.voltage ?? 0) * (portData.current ?? 0);
    const trusted = isTrusted(kioskId, portNumber);
    const reading = {
      watts: measured ? (portData.watts as number) : null,
      relayOn: portData.relay_on ?? false,
    };

    let remainingSeconds: number | null = null;
    let elapsedSeconds: number | null = null;
    if (activeSession) {
      elapsedSeconds = Math.max(
        0,
        Math.floor((now.getTime() - activeSession.startedAt.getTime()) / 1000),
      );
      remainingSeconds = meterRemaining(
        activeSession,
        reading,
        policy,
        now,
        trusted,
      );
    }

    // The device class shown: the session's recorded class while charging,
    // otherwise a live classification - but only from a trusted sensor.
    const liveClass: DeviceClass | null =
      trusted && measured && reading.relayOn
        ? classifyWatts(watts, policy)
        : null;
    const deviceClass = (activeSession?.deviceClass ??
      liveClass) as DeviceClass | null;

    results.push({
      port: portNumber,
      available: !activeSession,
      relay_on: reading.relayOn,
      voltage: portData.voltage ?? 0,
      current: portData.current ?? 0,
      watts,
      watts_measured: measured,
      // An OPEN relay leaves the socket conductor floating, and a floating line
      // picks up stray mains voltage - which the per-port calibration factor
      // then multiplies into a plausible-looking 130-147 V on a socket that a
      // meter reads at 3.3 V. The reading is still recorded (zeroing it would
      // hide a welded-closed relay, the one fault this number could reveal),
      // but consumers must not present it as the socket's voltage.
      voltage_valid: reading.relayOn,
      remaining_seconds: remainingSeconds,
      elapsed_seconds: elapsedSeconds,
      started_at: activeSession?.startedAt.toISOString() ?? null,
      device_class: deviceClass,
      device_label: deviceClass ? DEVICE_CLASS_LABEL[deviceClass] : null,
      energy_wh: activeSession
        ? Number(activeSession.energyWh.toFixed(3))
        : null,
      energy_budget_wh: activeSession
        ? activeSession.creditsUsed * policy.whPerCredit
        : null,
      // "enforced": metering can end or reject a session on this port.
      // "monitoring": readings are trusted but enforcement is switched off.
      // "untrusted": the sensor has not proven itself; time-only billing.
      metering: !trusted
        ? "untrusted"
        : policy.enforce
          ? "enforced"
          : "monitoring",
      max_device_watts: policy.maxDeviceWatts,
    });
  }
  return results;
}

// POST /sessions
const createSessionSchema = z.object({
  kiosk_id: z.number().int().positive(),
});

router.post(
  "/sessions",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = createSessionSchema.parse(req.body);
      log.kiosk(
        `Session CREATE — user #${req.userId} → kiosk #${body.kiosk_id}`,
      );

      const session = await prisma.kioskSession.create({
        data: { userId: req.userId!, kioskId: body.kiosk_id },
      });
      log.kiosk(
        `Session #${session.id} created — user #${req.userId} kiosk #${body.kiosk_id}`,
      );

      res.status(201).json({
        id: session.id,
        user_id: session.userId,
        kiosk_id: session.kioskId,
        started_at: session.startedAt,
        ended_at: session.endedAt,
      });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /sessions/:id
router.delete(
  "/sessions/:id",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id);
      log.kiosk(`Session END #${id} — user #${req.userId}`);

      const session = await prisma.kioskSession.findFirst({
        where: { id, userId: req.userId! },
      });
      if (!session) {
        log.kioskWarn(`Session #${id} not found for user #${req.userId}`);
        res.status(404).json({ error: "session not found" });
        return;
      }

      // Idempotent: ending an ended session keeps its original end time.
      const updated = session.endedAt
        ? session
        : await prisma.kioskSession.update({
            where: { id },
            data: { endedAt: new Date() },
          });
      log.kiosk(`Session #${id} ended`);

      res.json({
        id: updated.id,
        user_id: updated.userId,
        kiosk_id: updated.kioskId,
        started_at: updated.startedAt,
        ended_at: updated.endedAt,
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /deposits  (legacy — kept for backward compatibility)
const depositSchema = z.object({
  session_id: z.number().int().positive(),
  brand: z.string().optional(),
  volume_ml: z.number().int().positive().optional(),
  condition: z.enum(["perfect", "imperfect"]).optional(),
  confidence: z.number().optional(),
});

router.post(
  "/deposits",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = depositSchema.parse(req.body);
      log.kiosk(
        `Deposit (legacy) — user #${req.userId} session #${body.session_id} brand=${body.brand ?? "?"} vol=${body.volume_ml ?? "?"}mL`,
      );

      const session = await prisma.kioskSession.findFirst({
        where: { id: body.session_id, userId: req.userId! },
      });
      if (!session) {
        log.kioskWarn(
          `Deposit failed — session #${body.session_id} not found for user #${req.userId}`,
        );
        res.status(404).json({ error: "session not found" });
        return;
      }

      const creditsAwarded = body.volume_ml
        ? await creditsForVolume(body.volume_ml)
        : 0;
      log.kiosk(
        `Deposit — creditsAwarded=${creditsAwarded} for ${body.volume_ml ?? "?"}mL`,
      );

      const deposit = await prisma.bottleDeposit.create({
        data: {
          sessionId: body.session_id,
          brand: body.brand ?? null,
          volumeMl: body.volume_ml ?? null,
          condition: body.condition ?? null,
          confidence: body.confidence ?? null,
          creditsAwarded,
          status: "confirmed",
        },
      });

      const transaction =
        creditsAwarded > 0
          ? await awardCredits(
              req.userId!,
              creditsAwarded,
              "bottle_deposit",
              deposit.id,
            )
          : null;
      const updatedUser = await prisma.user.findUniqueOrThrow({
        where: { id: req.userId! },
      });
      await queueCommand(session.kioskId, "open_conveyor", {
        deposit_id: deposit.id,
      });
      log.kiosk(
        `Deposit #${deposit.id} confirmed — open_conveyor queued for kiosk #${session.kioskId}, credits=${creditsAwarded}`,
      );

      res.status(201).json({
        deposit: {
          id: deposit.id,
          session_id: deposit.sessionId,
          brand: deposit.brand,
          volume_ml: deposit.volumeMl,
          condition: deposit.condition,
          confidence: deposit.confidence,
          credits_awarded: deposit.creditsAwarded,
          status: deposit.status,
          timestamp: deposit.timestamp,
        },
        credits_awarded: creditsAwarded,
        new_balance: updatedUser.creditBalance,
        transaction,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ── Bottle FSM routes ──────────────────────────────────────────────────────────

const bottleApproveSchema = z.object({
  session_id: z.number().int().positive(),
  brand: z.string().optional(),
  volume_ml: z.number().int().positive().optional(),
  condition: z.enum(["perfect", "imperfect"]).optional(),
  confidence: z.number().optional(),
});

// POST /bottle/approve — AI approved. Create pending deposit, queue approve_bottle.
router.post(
  "/bottle/approve",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = bottleApproveSchema.parse(req.body);

      if (!(await guestActionAllowed(req.userId!, req.ip ?? "?"))) {
        log.kioskWarn(`Bottle approve refused — guest rate limit, ip=${req.ip}`);
        res.status(429).json({ error: "too many requests, try again later" });
        return;
      }

      log.kiosk(
        `[Stage 4] Bottle APPROVE received — user #${req.userId} session #${body.session_id} ` +
          `brand=${body.brand ?? "?"} vol=${body.volume_ml ?? "?"}mL ` +
          `cond=${body.condition ?? "?"} conf=${body.confidence ?? "?"}`,
      );

      const session = await prisma.kioskSession.findFirst({
        where: { id: body.session_id, userId: req.userId! },
      });
      if (!session) {
        log.kioskWarn(
          `Bottle approve failed — session #${body.session_id} not found for user #${req.userId}`,
        );
        res.status(404).json({ error: "session not found" });
        return;
      }

      // Bin-full cutoff: refuse new deposits once the bin hits the critical
      // alert threshold, instead of jamming a drop into a full bin.
      const latestTelemetry = await prisma.deviceTelemetry.findFirst({
        where: { kioskId: session.kioskId },
        orderBy: { timestamp: "desc" },
      });
      // From Settings, the same number the kiosk's banner and gauge use - this
      // was a hard-coded 95 that would have ignored a tuned cutoff. A null
      // level (sensor not echoing) does NOT block deposits: refusing everyone
      // because a sensor is dead would be worse than an unmeasured bin.
      const { fullPct } = binThresholds(await getSettings());

      if (latestTelemetry?.binLevel != null && latestTelemetry.binLevel >= fullPct) {
        log.kioskWarn(
          `Bottle approve refused — kiosk #${session.kioskId} bin at ${latestTelemetry.binLevel}%`,
        );
        res.status(409).json({ error: "bin_full" });
        return;
      }

      const creditsAwarded = body.volume_ml
        ? await creditsForVolume(body.volume_ml)
        : 0;
      log.kiosk(
        `Bottle APPROVE — creditsPending=${creditsAwarded}, queuing approve_bottle for kiosk #${session.kioskId}`,
      );

      const deposit = await prisma.bottleDeposit.create({
        data: {
          sessionId: body.session_id,
          brand: body.brand ?? null,
          volumeMl: body.volume_ml ?? null,
          condition: body.condition ?? null,
          confidence: body.confidence ?? null,
          creditsAwarded,
          status: "pending_bin",
        },
      });

      await queueCommand(session.kioskId, "approve_bottle", {
        deposit_id: deposit.id,
      });
      log.kiosk(
        `[Stage 4] Deposit #${deposit.id} created (pending_bin) — approve_bottle queued for kiosk #${session.kioskId} | credits_pending=${creditsAwarded}`,
      );

      res.status(201).json({
        deposit_id: deposit.id,
        status: "pending_bin",
        credits_pending: creditsAwarded,
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /bottle/reject — AI rejected. Queue reject_bottle. Since A 5.13.0 the
// belt does NOT reverse: it stays stopped (HOLDING) and the kiosk tells the
// person to take the bottle; /bottle/clear below ends the hold.
router.post(
  "/bottle/reject",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({ session_id: z.number().int().positive() })
        .parse(req.body);
      log.kiosk(
        `Bottle REJECT — user #${req.userId} session #${body.session_id}`,
      );

      const session = await prisma.kioskSession.findFirst({
        where: { id: body.session_id, userId: req.userId! },
      });
      if (!session) {
        log.kioskWarn(
          `Bottle reject failed — session #${body.session_id} not found for user #${req.userId}`,
        );
        res.status(404).json({ error: "session not found" });
        return;
      }

      await queueCommand(session.kioskId, "reject_bottle", {});
      log.kiosk(`reject_bottle queued for kiosk #${session.kioskId}`);

      res.json({ rejected: true });
    } catch (err) {
      next(err);
    }
  },
);

// POST /bottle/clear — the kiosk has checked that nothing is left on the belt
// (camera AI sees no bottle or object, and the entrance sensor is clear), so a
// new bottle may be inserted. Queues clear_conveyor: the board leaves HOLDING.
router.post(
  "/bottle/clear",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({ session_id: z.number().int().positive() })
        .parse(req.body);

      const session = await prisma.kioskSession.findFirst({
        where: { id: body.session_id, userId: req.userId! },
      });
      if (!session) {
        res.status(404).json({ error: "session not found" });
        return;
      }

      await queueCommand(session.kioskId, "clear_conveyor", {});
      log.kiosk(`clear_conveyor queued for kiosk #${session.kioskId}`);

      res.json({ cleared: true });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /:id/pair — the kiosk asks for a pairing code to display.
 *
 * Added 2026-09-18 with the removal of guest mode. The code is generated HERE,
 * with a CSPRNG, because collecting it hands over a login: until now the kiosk
 * browser invented it from `Date.now()` + `Math.random()`, which is neither
 * unpredictable nor guaranteed unique.
 *
 * Public, like /qr-status: the kiosk screen has no credentials of its own.
 * Rate-limited so nobody can mint codes in a loop.
 */
router.post(
  "/:id/pair",
  pairingStartRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const kioskId = parseInt(req.params.id);

      if (!Number.isInteger(kioskId) || kioskId <= 0) {
        res.status(400).json({ error: "invalid kiosk id" });
        return;
      }

      const kiosk = await prisma.kiosk.findUnique({ where: { id: kioskId } });

      if (!kiosk) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      // A signed-in temporary account asking for a code to save itself to
      // the app (D3). Optional: without a token this is the ordinary public
      // call. With one, it must be a live kiosk token for THIS kiosk, held by
      // an active guest account, or the screen is told its visit is over.
      let guestUserId: number | undefined;
      const bearer = (req.headers.authorization ?? "").replace("Bearer ", "").trim();

      if (bearer) {
        const p = (() => {
          try {
            return jwt.verify(bearer, config.JWT_SECRET) as { sub: string; ksid?: number };
          } catch {
            return null;
          }
        })();
        const uid = p ? parseInt(p.sub) : NaN;
        const s = p?.ksid !== undefined
          ? await prisma.kioskSession.findUnique({ where: { id: p.ksid } })
          : null;
        const g = Number.isInteger(uid) ? await guestOf(uid) : null;

        if (
          !p?.ksid ||
          !s ||
          s.kioskId !== kioskId ||
          !(await kioskSessionOpen(p.ksid, uid)) ||
          !g ||
          g.status !== "active" ||
          isExpired(g.lastActiveAt)
        ) {
          res.status(401).json({ error: "session ended" });
          return;
        }
        guestUserId = uid;
      }

      const { code, expiresAt } = startPairing(kioskId, Date.now(), guestUserId);

      res.json({
        session_token: code,
        expires_at: new Date(expiresAt).toISOString(),
        // Relative as well, so the screen can count down and fetch a fresh
        // code in time without trusting its own clock against the server's.
        expires_in: Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)),
        // An https link, so a phone WITHOUT the app opens the website's
        // download page instead of failing on an unhandled custom scheme.
        qr_url: pairingUrl(config.WEBSITE_URL, config.APP_DOWNLOAD_URL, kioskId, code),
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /qr-link
const qrLinkSchema = z.object({
  session_token: z.string().min(1),
  kiosk_id: z.number().int().positive(),
});

router.post(
  "/qr-link",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = qrLinkSchema.parse(req.body);
      log.kiosk(`QR-LINK — user #${req.userId} → kiosk #${body.kiosk_id}`);
      // Out of service for dataset gathering: nobody may start a visit.
      if (isDatasetActive(body.kiosk_id)) {
        res.status(503).json({
          error: "dataset_mode",
          message: "This kiosk is collecting training data right now. Please come back soon.",
        });
        return;
      }

      // The code must ALREADY exist, issued by POST /:id/pair. Until
      // 2026-09-18 this endpoint accepted any string the caller invented and
      // created the pending entry from it - so the strength of a code that
      // gates a login depended on the kiosk browser's `Math.random()`.
      const owner = pairingKiosk(body.session_token);

      if (owner === null) {
        log.kioskWarn("QR-LINK failed — unknown or expired code");
        res.status(404).json({ error: "pairing code not found or expired" });
        return;
      }
      if (owner !== body.kiosk_id) {
        log.kioskWarn(`QR-LINK failed — code belongs to kiosk #${owner}, not #${body.kiosk_id}`);
        res.status(400).json({ error: "pairing code is for a different kiosk" });
        return;
      }

      const kiosk = await prisma.kiosk.findUnique({
        where: { id: body.kiosk_id },
      });
      if (!kiosk) {
        log.kioskWarn(`QR-LINK failed — kiosk #${body.kiosk_id} not found`);
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      const session = await prisma.kioskSession.create({
        data: { userId: req.userId!, kioskId: body.kiosk_id },
      });
      const claimed = claimPairing(body.session_token, req.userId!, session.id);

      if (!claimed.ok) {
        // Someone else got there first, or it expired between the two calls.
        // Close the session made for this attempt so it cannot linger open.
        await prisma.kioskSession.update({
          where: { id: session.id },
          data: { endedAt: new Date() },
        });
        log.kioskWarn(`QR-LINK failed — ${claimed.reason}`);
        res.status(409).json({ error: claimed.reason });
        return;
      }
      log.kiosk(`QR-LINK — session #${session.id} created and code claimed`);

      // One screen, one person. A new link means whoever used this kiosk
      // before has gone, so end their session now: their token dies with it
      // (middleware/auth.ts), even if the screen never managed to end it
      // itself - a crash, a lost network, a browser that restored its tab.
      const stale = await prisma.kioskSession.updateMany({
        where: {
          kioskId: body.kiosk_id,
          endedAt: null,
          id: { not: session.id },
        },
        data: { endedAt: new Date() },
      });
      if (stale.count > 0) {
        log.kiosk(
          `QR-LINK — ended ${stale.count} earlier open session(s) on kiosk #${body.kiosk_id}`,
        );
      }

      res.json({
        session_id: session.id,
        kiosk: {
          id: kiosk.id,
          name: kiosk.name,
          location: kiosk.location,
          status: kiosk.status,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /qr-status
router.get(
  "/qr-status",
  // Throttled 2026-09-18. This endpoint returns an access token to whoever
  // presents a claimed code, and was previously unlimited - so guessing was
  // bounded only by bandwidth. The budget is sized for 2 s polling.
  pairingPollRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = req.query.token as string;
      if (!token) {
        res.status(400).json({ error: "token required" });
        return;
      }

      const pairing = consumePairing(token);

      if (pairing.status !== "claimed") {
        // "pending" and "unknown" answer identically on purpose: a caller
        // guessing codes learns nothing about which ones exist.
        res.json({ linked: false });
        return;
      }

      const entry = { userId: pairing.userId, sessionId: pairing.sessionId };
      const user = await prisma.user.findUnique({
        where: { id: entry.userId },
      });
      if (!user) {
        log.kioskWarn(`QR-STATUS — user #${entry.userId} not found`);
        res.json({ linked: false });
        return;
      }

      log.kiosk(
        `QR-STATUS — linked! user #${user.id} (${user.email}) session #${entry.sessionId}`,
      );

      // A guest saving itself to the app (D3): offer the move on the new
      // session. Only to a registered account, and only while the guest
      // account is still open. The kiosk shows it; /api/guest/claim-offer
      // takes it with this session's token.
      let guest_offer: { guest_number: string; credits: number } | null = null;

      if (pairing.guestUserId !== undefined && pairing.guestUserId !== user.id) {
        const [g, mine] = await Promise.all([guestOf(pairing.guestUserId), guestOf(user.id)]);
        const guestUser = g
          ? await prisma.user.findUnique({ where: { id: g.userId } })
          : null;

        if (g && guestUser && !mine && g.status === "active" && !isExpired(g.lastActiveAt)) {
          putClaimOffer(entry.sessionId, g.userId);
          guest_offer = { guest_number: g.issuedNumber, credits: guestUser.creditBalance };
          log.kiosk(`QR-STATUS — guest #${g.issuedNumber} offered to user #${user.id}`);
        }
      }

      // A KIOSK token, not the phone's kind (2026-09-19, brief 16 §11b K2):
      // bound to this kiosk session by `ksid`, so it stops working the moment
      // the session ends; never admin, because the screen is public even when
      // an admin pairs; and short-lived as a last backstop.
      const access_token = jwt.sign(
        { sub: user.id.toString(), isAdmin: false, ksid: entry.sessionId },
        config.JWT_SECRET,
        { expiresIn: config.KIOSK_TOKEN_EXPIRES_IN } as jwt.SignOptions,
      );

      res.json({
        linked: true,
        access_token,
        session_id: entry.sessionId,
        // Read fresh rather than replayed from a snapshot taken when the phone
        // scanned: the kiosk should open on the balance the user has NOW, not
        // the one they had a minute ago.
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          credit_balance: user.creditBalance,
          is_admin: user.isAdmin,
          is_guest: false,
        },
        guest_offer,
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /list
router.get(
  "/list",
  requireAuth,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const kiosks = await prisma.kiosk.findMany({ orderBy: { name: "asc" } });
      res.json(
        kiosks.map((k) => ({
          id: k.id,
          name: k.name,
          location: k.location,
          status: k.status,
          last_seen_at: k.lastSeenAt,
          created_at: k.createdAt,
        })),
      );
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /tariff — what a bottle is worth, and what a credit buys.
 *
 * Public on purpose (like /qr-status above): the kiosk's Start Now screen
 * (02-design-mandate.md §4.7.1) states these numbers *before* the user has
 * chosen guest-or-account, so no token exists yet. Nothing here is secret —
 * these are the same figures printed on the machine and the public website.
 *
 * It reads the live settings rather than letting clients hardcode the tiers,
 * because an admin can change them at runtime via PUT /api/admin/settings. A
 * hardcoded copy in the UI would silently drift the moment they did — this repo
 * has already shipped one screen showing a hardcoded credit figure that had no
 * relationship to the real balance.
 *
 * Deliberately NOT folded into /api/app-config: that route documents itself as
 * working without the database, because the mobile update-gate calls it before
 * login and must run even when the DB is down. This one needs the DB, so it
 * stays separate rather than weakening that guarantee.
 */
router.get(
  "/tariff",
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const s = await getSettings();
      const num = (key: string) => Number(s[key] ?? SETTING_DEFAULTS[key]);

      // Thesis Table 2.3. Each row's range is what it actually PAYS: a bottle
      // earns the largest row it reaches, so 330 mL earns the 237 mL row and
      // the label says 237-499, not the table's 237-290.
      const CATEGORY = ["Small", "Small", "Medium", "Medium", "Large", "Large"];
      const tiers = creditTiers(s);
      const minutesPerCredit = num("base_minutes_per_credit");
      const referenceWatts = num("power_rate_reference_watts");

      res.json({
        tiers: tiers.map((t, i) => {
          const next = tiers[i + 1];
          return {
            label: CATEGORY[i] ?? "Bottle",
            min_ml: t.minMl,
            max_ml: next ? next.minMl - 1 : null,
            size_label: next ? `${t.minMl}–${next.minMl - 1} mL` : `${t.minMl} mL and up`,
            credits: t.points,
          };
        }),
        minutes_per_credit: minutesPerCredit,
        max_charging_seconds: num("max_charging_seconds"),
        // Whether a point is also an energy allowance. The Start screen must
        // not promise a laptop owner the table minutes once the power rate is
        // on: above reference_watts, points go proportionally faster.
        power_rate_enabled: s.power_rate_enabled === "true",
        reference_watts: referenceWatts,
        wh_per_credit: (referenceWatts * minutesPerCredit) / 60,
        max_device_watts: num("load_max_device_watts"),
        load_limits_enforced: s.load_enforcement_enabled === "true",
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /:id/ports
router.get(
  "/:id/ports",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const kioskId = parseInt(req.params.id);
      const kiosk = await prisma.kiosk.findUnique({ where: { id: kioskId } });
      if (!kiosk) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }
      res.json(await getPortStatus(kioskId));
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /:id/events?after=<seq> — long-poll replacement for /:id/sse, which
 * cannot work through a Cloudflare quick tunnel (see sseService.ts). Same
 * events, same shapes. On a reset the client gets the current port status so
 * the slot rail is never blank while it waits for the next telemetry frame.
 */
router.get(
  "/:id/events",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const kioskId = parseInt(req.params.id);
      const kiosk = await prisma.kiosk.findUnique({ where: { id: kioskId } });
      if (!kiosk) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      const raw = Number.parseInt(String(req.query.after ?? "-1"), 10);
      const after = Number.isFinite(raw) ? raw : -1;
      const r = await kioskEvents(String(kioskId)).wait(after, (cleanup) =>
        req.on("close", cleanup),
      );
      const events = r.reset
        ? [{ type: "ports", ports: await getPortStatus(kioskId) }]
        : r.events;

      if (res.writableEnded || req.destroyed) return;
      res.json({ seq: r.seq, reset: r.reset, events });
    } catch (err) {
      next(err);
    }
  },
);

// GET /:id/sse — auth via ?token= (EventSource cannot set headers)
router.get(
  "/:id/sse",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const kioskId = parseInt(req.params.id);
      const kiosk = await prisma.kiosk.findUnique({ where: { id: kioskId } });
      if (!kiosk) {
        res.status(404).json({ error: "kiosk not found" });
        return;
      }

      log.kiosk(`SSE client connected → kiosk #${kioskId} (${kiosk.name})`);
      sseHeaders(res);
      addKioskClient(String(kioskId), res);

      req.on("close", () =>
        log.kiosk(`SSE client disconnected — kiosk #${kioskId}`),
      );

      const portStatus = await getPortStatus(kioskId);
      res.write(
        `data: ${JSON.stringify({ type: "ports", ports: portStatus })}\n\n`,
      );
    } catch (err) {
      next(err);
    }
  },
);

export { getPortStatus };
export default router;
