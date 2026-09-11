import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import prisma from "../prisma";
import { requireDeviceKey } from "../middleware/deviceAuth";
import {
  getPendingCommands,
  ackCommand,
  queueCommand,
} from "../services/commandService";
import { broadcastToAdmin, broadcastToKiosk } from "../services/sseService";
import { getPortStatus } from "./kiosk";
import { awardCredits } from "../services/creditService";
import { log } from "../logger";
import { DeviceRequest } from "../types";

const router = Router();
router.use(requireDeviceKey);

async function touchKiosk(kioskId: number) {
  return prisma.kiosk.update({
    where: { id: kioskId },
    data: { status: "online", lastSeenAt: new Date() },
  });
}

// GET /commands
router.get(
  "/commands",
  async (req: DeviceRequest, res: Response, next: NextFunction) => {
    try {
      const kioskId = req.kiosk!.id;

      await touchKiosk(kioskId);

      const commands = await getPendingCommands(kioskId);
      if (commands.length > 0) {
        log.device(
          `kiosk #${kioskId} poll — ${commands.length} pending command(s): ${commands.map((c) => c.commandType).join(", ")}`,
        );
      }

      res.json({
        commands: commands.map((c) => ({
          id: c.id,
          command_type: c.commandType,
          payload: c.payload
            ? (() => {
                try {
                  return JSON.parse(c.payload!);
                } catch {
                  return {};
                }
              })()
            : {},
          status: c.status,
          created_at: c.createdAt,
          acked_at: c.ackedAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /commands/:id/ack
router.post(
  "/commands/:id/ack",
  async (req: DeviceRequest, res: Response, next: NextFunction) => {
    try {
      const commandId = parseInt(req.params.id);
      const kioskId = req.kiosk!.id;
      log.device(`kiosk #${kioskId} ACK command #${commandId}`);
      await ackCommand(commandId, kioskId);
      res.json({ acked: commandId });
    } catch (err) {
      next(err);
    }
  },
);

const ultrasonicSchema = z
  .object({
    entrance_cm: z.number().optional(),
    bin_top_cm: z.number().optional(),
    bin_bot_cm: z.number().optional(),
  })
  .optional();

const telemetrySchema = z.object({
  kiosk_id: z.number().int().positive().optional(),
  ports: z
    .array(
      z.object({
        // `port` and `overcurrent` were missing until 2026-09-11. The firmware
        // has always sent both; zod strips undeclared keys silently, so the
        // port number and the overcurrent flag never reached the database and
        // the admin console could not identify or flag a port. Overcurrent is
        // the single most safety-relevant signal this device produces, and it
        // was being dropped at the API boundary without a word.
        port: z.number().int().optional(),
        voltage: z.number().optional(),
        current: z.number().optional(),
        relay_on: z.boolean().optional(),
        overcurrent: z.boolean().optional(),
      }),
    )
    .optional(),
  // ESP32-A reports whether its UART link to ESP32-B is up. With the link
  // down every port reads 0.00, which is indistinguishable from "idle" unless
  // this flag travels with it.
  sensor_link: z.boolean().optional(),
  bin_level: z.number().int().optional(),
  ultrasonic: ultrasonicSchema,
  bottle_at_entrance: z.boolean().optional(),
  bottle_in_bin: z.boolean().optional(),
  scan_timed_out: z.boolean().optional(),
  fsm_state: z.string().optional(),
});

// POST /telemetry
router.post(
  "/telemetry",
  async (req: DeviceRequest, res: Response, next: NextFunction) => {
    try {
      const body = telemetrySchema.parse(req.body);
      const {
        ports: rawPorts = [],
        sensor_link,
        bin_level,
        ultrasonic,
        bottle_at_entrance,
        bottle_in_bin,
        scan_timed_out,
        fsm_state,
      } = body;

      // Fill in the port number when the device omits it, so stored rows and
      // the admin console can always identify which port a reading belongs to
      // rather than relying on array position surviving every hop.
      const ports = rawPorts.map((p, i) => ({ ...p, port: p.port ?? i + 1 }));
      const kioskId = req.kiosk!.id;

      await touchKiosk(kioskId);

      await prisma.deviceTelemetry.create({
        data: {
          kioskId,
          portData: JSON.stringify(ports),
          binLevel: bin_level ?? null,
        },
      });

      const activePorts = ports.filter((p) => p.relay_on).length;
      log.device(
        `kiosk #${kioskId} telemetry — ` +
          `fsm=${fsm_state ?? "idle"} ` +
          `bin=${bin_level ?? "?"}% ` +
          `ports=${activePorts} active ` +
          `entrance=${bottle_at_entrance ?? false} ` +
          `inBin=${bottle_in_bin ?? false}`,
      );

      // Auto-complete expired charging sessions
      const activeSessions = await prisma.chargingSession.findMany({
        where: { kioskId, status: "active" },
      });

      for (const session of activeSessions) {
        const elapsed = Math.floor(
          (Date.now() - session.startedAt.getTime()) / 1000,
        );
        if (elapsed >= session.durationSeconds) {
          log.charging(
            `kiosk #${kioskId} — session #${session.id} expired (port ${session.portNumber}), auto-completing`,
          );
          await prisma.chargingSession.update({
            where: { id: session.id },
            data: { status: "completed", endedAt: new Date() },
          });
          await queueCommand(kioskId, "deactivate_port", {
            port: session.portNumber,
          });
          log.charging(
            `kiosk #${kioskId} — queued deactivate_port for port ${session.portNumber}`,
          );
        }
      }

      // ── Bin confirmation — award credits when bottle lands ────────────────────
      if (bottle_in_bin === true) {
        log.device(
          `[Stage 5] bottle_in_bin=true received from ESP32 — kiosk #${kioskId}, looking for pending deposit`,
        );

        const pendingDeposit = await prisma.bottleDeposit.findFirst({
          where: { status: "pending_bin", session: { kioskId } },
          include: { session: true },
          orderBy: { timestamp: "desc" },
        });

        if (pendingDeposit) {
          log.device(
            `[Stage 5] Confirming deposit #${pendingDeposit.id} — ${pendingDeposit.creditsAwarded} credits → user #${pendingDeposit.session.userId}`,
          );

          await prisma.bottleDeposit.update({
            where: { id: pendingDeposit.id },
            data: { status: "confirmed" },
          });

          if (pendingDeposit.creditsAwarded > 0) {
            await awardCredits(
              pendingDeposit.session.userId,
              pendingDeposit.creditsAwarded,
              "bottle_deposit",
              pendingDeposit.id,
            );
            log.device(
              `kiosk #${kioskId} — awarded ${pendingDeposit.creditsAwarded} credits to user #${pendingDeposit.session.userId}`,
            );
          }

          broadcastToKiosk(String(kioskId), {
            type: "bottleInBin",
            confirmed: true,
            deposit_id: pendingDeposit.id,
            credits_awarded: pendingDeposit.creditsAwarded,
          });
        } else {
          log.deviceWarn(
            `kiosk #${kioskId} — bottle_in_bin=true but no pending deposit found`,
          );
        }
      } else if (bottle_in_bin === false && fsm_state === "confirming") {
        log.device(
          `kiosk #${kioskId} — bin timeout (fsm=confirming), rejecting pending deposit`,
        );

        const pendingDeposit = await prisma.bottleDeposit.findFirst({
          where: { status: "pending_bin", session: { kioskId } },
          orderBy: { timestamp: "desc" },
        });

        if (pendingDeposit) {
          await prisma.bottleDeposit.update({
            where: { id: pendingDeposit.id },
            data: { status: "rejected", creditsAwarded: 0 },
          });
          log.deviceWarn(
            `kiosk #${kioskId} — deposit #${pendingDeposit.id} rejected (bin timeout)`,
          );
        }

        broadcastToKiosk(String(kioskId), {
          type: "bottleInBin",
          confirmed: false,
          credits_awarded: 0,
        });
      }

      // Broadcast telemetry to admin SSE
      broadcastToAdmin({
        type: "telemetry",
        kioskId,
        // Sent under BOTH keys deliberately. The admin console reads
        // `ev.portData` (it has since it was written); this broadcast only
        // ever sent `ports`, so the handler's `if (ev.portData)` was never
        // true and the kiosk detail page showed "—" for every port
        // indefinitely. Same failure shape as the Paginated<T> bug that left
        // five admin pages permanently blank. Emitting both keys fixes it
        // without a lockstep deploy of API and console.
        ports,
        portData: ports,
        sensorLink: sensor_link ?? null,
        binLevel: bin_level ?? null,
        ultrasonic: ultrasonic ?? null,
        bottleAtEntrance: bottle_at_entrance ?? false,
        bottleInBin: bottle_in_bin ?? false,
        scanTimedOut: scan_timed_out ?? false,
        fsmState: fsm_state ?? "idle",
        timestamp: new Date(),
      });

      // Broadcast port + FSM state to kiosk SSE clients
      const portStatus = await getPortStatus(kioskId);
      broadcastToKiosk(String(kioskId), {
        type: "ports",
        ports: portStatus,
        bottleAtEntrance: bottle_at_entrance ?? false,
        scanTimedOut: scan_timed_out ?? false,
        fsmState: fsm_state ?? "idle",
      });

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
