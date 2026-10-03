import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import prisma from "../prisma";
import { requireAuth } from "../middleware/auth";
import { guestActionAllowed } from "../middleware/rateLimit";
import { spendCredits } from "../services/creditService";
import { queueCommand } from "../services/commandService";
import { calcDurationSeconds } from "../services/chargingService";
import { log } from "../logger";
import { AuthRequest } from "../types";

const router = Router();

function sessionToJson(s: {
  id: number;
  userId: number;
  kioskId: number;
  portNumber: number;
  creditsUsed: number;
  durationSeconds: number;
  wattSnapshot: number | null;
  energyWh: number;
  peakWatts: number | null;
  deviceClass: string | null;
  endReason: string | null;
  startedAt: Date;
  endedAt: Date | null;
  status: string;
}) {
  return {
    id: s.id,
    user_id: s.userId,
    kiosk_id: s.kioskId,
    port_number: s.portNumber,
    credits_used: s.creditsUsed,
    duration_seconds: s.durationSeconds,
    watt_snapshot: s.wattSnapshot,
    energy_wh: s.energyWh,
    peak_watts: s.peakWatts,
    device_class: s.deviceClass,
    end_reason: s.endReason,
    started_at: s.startedAt,
    ended_at: s.endedAt,
    status: s.status,
  };
}

const startSchema = z.object({
  kiosk_id: z.number().int().positive(),
  port_number: z.number().int().min(1).max(4),
  // Points, in half-point steps: a 190 mL bottle earns 0.5 (Table 2.3).
  credits: z.number().positive().multipleOf(0.5),
});

// POST /start
router.post(
  "/start",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const body = startSchema.parse(req.body);
      log.charging(
        `START — user #${req.userId} → kiosk #${body.kiosk_id} port #${body.port_number} credits=${body.credits}`,
      );

      if (!(await guestActionAllowed(req.userId!, req.ip ?? "?"))) {
        log.chargingWarn(`START refused — guest rate limit, ip=${req.ip}`);
        res.status(429).json({ error: "too many requests, try again later" });
        return;
      }

      const activeOnPort = await prisma.chargingSession.findFirst({
        where: {
          kioskId: body.kiosk_id,
          portNumber: body.port_number,
          status: "active",
        },
      });
      if (activeOnPort) {
        log.chargingWarn(
          `START failed — kiosk #${body.kiosk_id} port #${body.port_number} already in use`,
        );
        res.status(409).json({ error: "port already in use" });
        return;
      }

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: req.userId! },
      });
      if (user.creditBalance < body.credits) {
        log.chargingWarn(
          `START failed — user #${req.userId} insufficient credits (has ${user.creditBalance}, needs ${body.credits})`,
        );
        res.status(400).json({ error: "insufficient credits" });
        return;
      }

      const { durationSeconds, wattSnapshot } = await calcDurationSeconds(
        body.kiosk_id,
        body.port_number,
        body.credits,
      );
      log.charging(
        `START — duration=${durationSeconds}s watt=${wattSnapshot ?? 0}W`,
      );

      const chargingSession = await prisma.chargingSession.create({
        data: {
          userId: req.userId!,
          kioskId: body.kiosk_id,
          portNumber: body.port_number,
          creditsUsed: body.credits,
          durationSeconds,
          wattSnapshot,
          status: "active",
        },
      });

      let transaction;

      try {
        transaction = await spendCredits(
          req.userId!,
          body.credits,
          "charging_session",
          chargingSession.id,
        );
      } catch {
        // The balance went below the price after the check above (a guest
        // claim moved it, or a second start raced this one). Close the row so
        // it cannot hold the port "active" with nothing paid and no relay on.
        await prisma.chargingSession.update({
          where: { id: chargingSession.id },
          data: { status: "error", endedAt: new Date(), endReason: "insufficient_credits" },
        });
        res.status(400).json({ error: "insufficient credits" });
        return;
      }

      await queueCommand(body.kiosk_id, "activate_port", {
        port: body.port_number,
        duration_seconds: durationSeconds,
      });
      log.charging(
        `Session #${chargingSession.id} started — activate_port queued for kiosk #${body.kiosk_id} port #${body.port_number}`,
      );

      res.status(201).json({
        charging_session: sessionToJson(chargingSession),
        new_balance: transaction.balanceAfter,
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /stop/:id
router.post(
  "/stop/:id",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id);
      log.charging(`STOP — user #${req.userId} session #${id}`);

      const session = await prisma.chargingSession.findFirst({
        where: { id, userId: req.userId!, status: "active" },
      });
      if (!session) {
        log.chargingWarn(
          `STOP failed — session #${id} not found or not active for user #${req.userId}`,
        );
        res.status(404).json({ error: "active session not found" });
        return;
      }

      const updated = await prisma.chargingSession.update({
        where: { id },
        data: {
          status: "interrupted",
          endReason: "user_stopped",
          endedAt: new Date(),
        },
      });

      await queueCommand(session.kioskId, "deactivate_port", {
        port: session.portNumber,
      });
      log.charging(
        `Session #${id} interrupted — deactivate_port queued for kiosk #${session.kioskId} port #${session.portNumber}`,
      );

      res.json(sessionToJson(updated));
    } catch (err) {
      next(err);
    }
  },
);

// GET /active
router.get(
  "/active",
  requireAuth,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const sessions = await prisma.chargingSession.findMany({
        where: { userId: req.userId!, status: "active" },
        orderBy: { startedAt: "desc" },
      });
      res.json(sessions.map(sessionToJson));
    } catch (err) {
      next(err);
    }
  },
);

export default router;
