import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import prisma from "../prisma";
import { requireDeviceKey } from "../middleware/deviceAuth";
import {
  getPendingCommands,
  ackCommand,
  queueCommand,
} from "../services/commandService";
import {
  broadcastToAdmin,
  broadcastToKiosk,
  deviceWakeChannel,
} from "../services/sseService";
import { getPortStatus } from "./kiosk";
import { awardCredits } from "../services/creditService";
import { getSettings } from "../services/settingsService";
import { applyCalibration } from "../services/calibrationService";
import { binLevelFrom, settleBinPercent } from "../services/binLevelService";
import { recordBoardEvent } from "../services/boardHealthService";
import { pushConveyorConfig, recordConveyorApplied } from "../services/conveyorConfigService";
import {
  DEVICE_CLASS_LABEL,
  meterTick,
  observeTrust,
  policyFromSettings,
} from "../services/loadMeteringService";
import { log } from "../logger";
import { DeviceRequest } from "../types";

const router = Router();
router.use(requireDeviceKey);

// Telemetry arrives every ~0.5 s (ESP32-A 5.10.0) so the kiosk and console
// react in real time; rows are still written at this interval so history stays
// readable and the table does not grow 10x for no analytical gain.
const TELEMETRY_STORE_MS = 5000;
const lastStoredAt = new Map<number, number>();

// Every committed write waits on MySQL's disk flush, which on this host
// (Docker Desktop on Windows) is slow. At ESP32-A 5.10.0's 2 frames/s, writing
// last_seen_at on EVERY frame queued each request behind the previous one's
// COMMIT on the kiosk row: telemetry POSTs took 1-9 s and the bridge's reader
// stalled with them (2026-09-24, processlist: COMMIT "waiting for handler
// commit" + UPDATE kiosks in LOCK WAIT). The offline sweep's threshold is
// 120 s, so recording "seen" every 10 s loses nothing.
const TOUCH_KIOSK_MS = 10_000;
const lastTouchedAt = new Map<number, number>();

async function touchKiosk(kioskId: number) {
  const last = lastTouchedAt.get(kioskId) ?? 0;
  if (Date.now() - last < TOUCH_KIOSK_MS) return;
  lastTouchedAt.set(kioskId, Date.now());
  await prisma.kiosk.update({
    where: { id: kioskId },
    data: { status: "online", lastSeenAt: new Date() },
  });
}

// Same reason, for charging sessions: persist the meter at most every 5 s,
// unless something the rules depend on changed (see the metering loop).
const METER_PERSIST_MS = 5_000;
const sameTime = (a: Date | null | undefined, b: Date | null | undefined) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * Settle the kiosk's pending deposit from a bin verdict — at most once.
 *
 * Two paths report the same drop now: the board's `bin_result` event (instant)
 * and the `bottle_in_bin` field in every telemetry frame while CONFIRMING (a
 * backup, and several frames long at 2 Hz). Reading the deposit and then
 * updating it let two of them both see "pending_bin" and both award credits,
 * so the transition is claimed with ONE conditional update and only the winner
 * awards and broadcasts.
 */
async function resolveBin(kioskId: number, confirmed: boolean, source: string) {
  const pending = await prisma.bottleDeposit.findFirst({
    where: { status: "pending_bin", session: { kioskId } },
    include: { session: true },
    orderBy: { timestamp: "desc" },
  });

  // Normal for every frame after the first: the deposit is already settled.
  if (!pending) return;

  const claimed = await prisma.bottleDeposit.updateMany({
    where: { id: pending.id, status: "pending_bin" },
    data: confirmed
      ? { status: "confirmed" }
      : { status: "rejected", creditsAwarded: 0 },
  });

  if (claimed.count !== 1) return;

  if (confirmed) {
    log.device(
      `[Stage 5] deposit #${pending.id} confirmed in bin (${source}) — ${pending.creditsAwarded} credits → user #${pending.session.userId}`,
    );
    if (pending.creditsAwarded > 0) {
      await awardCredits(
        pending.session.userId,
        pending.creditsAwarded,
        "bottle_deposit",
        pending.id,
      );
    }
  } else {
    log.deviceWarn(
      `kiosk #${kioskId} — deposit #${pending.id} rejected: bottle not seen in bin (${source})`,
    );
  }

  broadcastToKiosk(String(kioskId), {
    type: "bottleInBin",
    confirmed,
    deposit_id: pending.id,
    credits_awarded: confirmed ? pending.creditsAwarded : 0,
  });
}

// GET /commands
router.get(
  "/commands",
  async (req: DeviceRequest, res: Response, next: NextFunction) => {
    try {
      const kioskId = req.kiosk!.id;

      await touchKiosk(kioskId);

      let commands = await getPendingCommands(kioskId);

      // ?wait=<seconds> turns this into a long poll: hold the request open
      // until a command is queued, rather than answering "nothing" every 2 s.
      // Capped at 25 s, well inside Cloudflare's limit and the bridge's own
      // read timeout. The bridge falls back to plain polling if it omits this.
      const waitParam = Number.parseFloat(String(req.query.wait ?? "0"));
      const waitMs = Math.min(Math.max(waitParam, 0), 25) * 1000;
      if (commands.length === 0 && waitMs > 0) {
        await deviceWakeChannel(kioskId).wait(
          deviceWakeChannel(kioskId).seq,
          (cleanup) => req.on("close", cleanup),
          waitMs,
        );
        if (res.writableEnded || req.destroyed) return;
        commands = await getPendingCommands(kioskId);
      }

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

/**
 * POST /events — board events that are not telemetry.
 *
 * The board has always emitted these (`EC>{"t":"boot"}`, `pong`, and now
 * `nudge_done`); the bridge logged them and threw them away, because there was
 * nowhere to send them. That was fine while they were only diagnostics and
 * stopped being fine with `nudge_done`, which is time-critical.
 *
 * Why an event and not a telemetry field: telemetry is emitted on its own 2 s
 * timer, so a field could arrive up to a full cycle after the belt stopped —
 * useless for synchronising a 1.7 s stationary window. This path is immediate.
 *
 * Deliberately permissive about shape. It forwards what the board said and
 * lets the kiosk decide; a future board event should not need a server deploy
 * to reach the screen.
 */
const deviceEventSchema = z
  .object({ t: z.string().min(1).max(40) })
  .passthrough();

router.post(
  "/events",
  async (req: DeviceRequest, res: Response, next: NextFunction) => {
    try {
      const body = deviceEventSchema.parse(req.body);
      const kioskId = req.kiosk!.id;

      if (body.t === "nudge_done") {
        // The belt has just stopped and the bottle is still. The kiosk
        // captures on this instead of a blind timer that free-ran against the
        // firmware's own, drifting into the moving window.
        broadcastToKiosk(String(kioskId), {
          type: "nudgeDone",
          seq: typeof body.seq === "number" ? body.seq : 0,
          stillMs: typeof body.still_ms === "number" ? body.still_ms : null,
        });
      } else if (body.t === "bottle_detected") {
        // The belt has just started for a bottle at the entrance. Telemetry
        // says the same thing up to 2 s later; the deposit screen starts its
        // scan loop on this so it is already waiting for the first nudge_done
        // instead of missing it and waiting a whole extra nudge cycle.
        broadcastToKiosk(String(kioskId), { bottleAtEntrance: true });
      } else if (body.t === "bin_result") {
        // The board's final bin verdict, sent the instant it knows (a hit
        // during the drop) or once its re-check ends (a miss). The ONLY thing
        // that rejects a deposit - see resolveBin.
        await resolveBin(kioskId, body.confirmed === true, "event");
      } else {
        // `boot` and the bridge's controller_missing/back feed the admin
        // Alerts page's crash-loop and missing-board alerts.
        recordBoardEvent(kioskId, body);
        if (body.t === "boot") {
          // The board keeps the conveyor timings in RAM, so a boot loses them.
          pushConveyorConfig(kioskId).catch((e) =>
            log.deviceWarn(`kiosk #${kioskId} could not queue conveyor config: ${e}`),
          );
        } else if (body.t === "conveyor_cfg") {
          recordConveyorApplied(kioskId, body);
        }
        log.device(`kiosk #${kioskId} event — ${JSON.stringify(body).slice(0, 160)}`);
      }

      res.json({ received: true });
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
        // REAL power from ESP32-B, rev 5.1.0+ firmware (mean of v*i over two
        // mains cycles). Declared here or zod strips it — the exact way
        // `overcurrent` was silently dropped until 2026-09-11. Load metering
        // uses only this; older frames without it are never enforced on.
        watts: z.number().optional(),
        // Quadrature product, rev 5.2.0+ firmware. With it the server can
        // cancel the sensors' fixed phase error (calibrationService.ts).
        watts_q: z.number().optional(),
      }),
    )
    .optional(),
  // ESP32-A reports whether its UART link to ESP32-B is up. With the link
  // down every port reads 0.00, which is indistinguishable from "idle" unless
  // this flag travels with it.
  sensor_link: z.boolean().optional(),
  bin_level: z.number().int().optional(),
  ultrasonic: ultrasonicSchema,
  // WHY each ultrasonic reading failed, from A 5.4.0. Declared here or zod
  // strips it without a word - the exact way `overcurrent` was silently lost
  // until 2026-09-11. "no_echo_start" and "stuck_high" point at opposite
  // halves of the circuit, which a bare 400.0 cm cannot distinguish.
  ultrasonic_fault: z
    .object({
      entrance: z.string().optional(),
      bin_top: z.string().optional(),
      bin_bot: z.string().optional(),
    })
    .optional(),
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
        ultrasonic_fault,
        bottle_at_entrance,
        bottle_in_bin,
        scan_timed_out,
        fsm_state,
      } = body;

      // Fill in the port number when the device omits it, so stored rows and
      // the admin console can always identify which port a reading belongs to
      // rather than relying on array position surviving every hop.
      const numbered = rawPorts.map((p, i) => ({ ...p, port: p.port ?? i + 1 }));
      // Then correct each port by its own calibration factor, once, here - so
      // every consumer downstream sees the same corrected numbers.
      const settings = await getSettings();
      const ports = applyCalibration(numbered, settings);

      // Bin level is DERIVED here from the raw distances, never taken from the
      // board. A no-echo sensor comes back as null rather than 0%, so a dead
      // sensor can never read as an empty bin - see binLevelService.ts.
      const bin = binLevelFrom(ultrasonic, settings);
      const kioskId = req.kiosk!.id;
      const binPercent = bin_level ?? settleBinPercent(kioskId, bin.percent);

      await touchKiosk(kioskId);

      // Store at most one row per TELEMETRY_STORE_MS per kiosk, but broadcast
      // every frame. The board reports faster than before so the console feels
      // live; the database does not need five times the rows to achieve that.
      const lastStored = lastStoredAt.get(kioskId) ?? 0;
      if (Date.now() - lastStored >= TELEMETRY_STORE_MS) {
        lastStoredAt.set(kioskId, Date.now());
        await prisma.deviceTelemetry.create({
          data: {
            kioskId,
            portData: JSON.stringify(ports),
            binLevel: binPercent ?? null,
          },
        });
      }

      const activePorts = ports.filter((p) => p.relay_on).length;
      log.device(
        `kiosk #${kioskId} telemetry — ` +
          `fsm=${fsm_state ?? "MISSING"} ` +
          `bin=${binPercent ?? `? (${bin.status})`}% ` +
          `ports=${activePorts} active ` +
          `entrance=${bottle_at_entrance ?? false} ` +
          `inBin=${bottle_in_bin ?? false}`,
      );

      // ── Load metering + session end ─────────────────────────────────────────
      // Replaces the old time-only expiry. Every tick: learn which ports'
      // sensors can be trusted (from de-energised readings), meter energy on
      // active sessions, detect the device class, and end a session on time,
      // on its energy allowance, or for an unsupported load. See
      // services/loadMeteringService.ts for why each rule is shaped as it is.
      const policy = policyFromSettings(await getSettings());
      const now = new Date();
      const trustedByPort = new Map<number, boolean>();
      for (const p of ports) {
        trustedByPort.set(
          p.port,
          observeTrust(
            kioskId,
            p.port,
            { watts: p.watts ?? null, relayOn: p.relay_on ?? false },
            sensor_link ?? null,
            policy,
          ),
        );
      }

      const activeSessions = await prisma.chargingSession.findMany({
        where: { kioskId, status: "active" },
      });

      for (const session of activeSessions) {
        const p = ports.find((x) => x.port === session.portNumber);
        const reading = {
          watts: p?.watts ?? null,
          relayOn: p?.relay_on ?? false,
        };
        const r = meterTick(
          session,
          reading,
          policy,
          now,
          trustedByPort.get(session.portNumber) ?? false,
        );
        const metered = {
          energyWh: r.energyWh,
          peakWatts: r.peakWatts,
          deviceClass: r.deviceClass,
          lastMeteredAt: r.lastMeteredAt,
          overLimitSince: r.overLimitSince,
        };

        if (!r.end) {
          // Skipping a write loses nothing: energy is integrated from the
          // last SAVED lastMeteredAt, so the next saved tick covers the gap.
          // But the over-limit window, class and peak must be saved the
          // moment they change, or the rejection window would restart every
          // frame and never mature.
          const since = session.lastMeteredAt ?? session.startedAt;
          const changed =
            !sameTime(r.overLimitSince, session.overLimitSince) ||
            r.deviceClass !== session.deviceClass ||
            r.peakWatts !== session.peakWatts;
          if (!changed && now.getTime() - since.getTime() < METER_PERSIST_MS) {
            continue;
          }
          await prisma.chargingSession.update({
            where: { id: session.id },
            data: metered,
          });
          continue;
        }

        const rejected = r.end.reason === "unsupported_load";
        log.charging(
          `kiosk #${kioskId} — session #${session.id} port ${session.portNumber} ended: ` +
            `${r.end.reason} (energy ${r.energyWh.toFixed(2)} Wh, peak ${r.peakWatts?.toFixed(0) ?? "?"} W, ` +
            `device ${r.deviceClass ?? "unknown"})`,
        );
        await prisma.chargingSession.update({
          where: { id: session.id },
          data: {
            ...metered,
            status: rejected ? "error" : "completed",
            endReason: r.end.reason,
            endedAt: now,
          },
        });
        await queueCommand(kioskId, "deactivate_port", {
          port: session.portNumber,
        });

        if (r.end.refund) {
          await awardCredits(
            session.userId,
            session.creditsUsed,
            "charging_refund",
            session.id,
          );
          log.chargingWarn(
            `kiosk #${kioskId} — port ${session.portNumber} cut: ${reading.watts?.toFixed(0)} W exceeds ` +
              `${policy.maxDeviceWatts} W for ${policy.rejectAfterSeconds}s; refunded ${session.creditsUsed} credit(s) to user #${session.userId}`,
          );
          const event = {
            type: "unsupportedLoad",
            kioskId,
            port: session.portNumber,
            watts: reading.watts,
            maxWatts: policy.maxDeviceWatts,
            refundedCredits: session.creditsUsed,
            message:
              `${DEVICE_CLASS_LABEL.unsupported} on port ${session.portNumber}. ` +
              `This kiosk charges phones, power banks and laptops only. ` +
              `Your ${session.creditsUsed} credit(s) were refunded.`,
          };
          broadcastToKiosk(String(kioskId), event);
          broadcastToAdmin(event);
        }
      }

      // ── Bin confirmation (backup path) ─────────────────────────────────────
      // The board's `bin_result` event settles a drop instantly; this catches
      // the case where that one event was lost. Confirm only: "confirming and
      // not in bin" is also what the board reports for the whole of its 4 s
      // re-check, and rejecting on it threw away bottles the re-check was
      // about to find. A miss is settled by the event alone.
      if (bottle_in_bin === true) {
        await resolveBin(kioskId, true, "telemetry");
      }

      // Port status is computed once and sent to BOTH audiences: it carries
      // the per-session metering (device class, energy, remaining) that the
      // raw telemetry frame does not.
      const portStatus = await getPortStatus(kioskId);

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
        portStatus,
        sensorLink: sensor_link ?? null,
        binLevel: binPercent ?? null,
        binStatus: bin.status,
        ultrasonic: ultrasonic ?? null,
        bottleAtEntrance: bottle_at_entrance ?? false,
        bottleInBin: bottle_in_bin ?? false,
        scanTimedOut: scan_timed_out ?? false,
        fsmState: fsm_state ?? "idle",
        timestamp: new Date(),
      });

      // Broadcast port + FSM state to kiosk SSE clients
      broadcastToKiosk(String(kioskId), {
        type: "ports",
        ports: portStatus,
        bottleAtEntrance: bottle_at_entrance ?? false,
        scanTimedOut: scan_timed_out ?? false,
        fsmState: fsm_state ?? "idle",
        // Added 2026-09-14. None of these reached the kiosk screen before, so
        // its bin gauge rendered `binLevel ?? 0` against a value that never
        // arrived - a confident 0% on a bin nobody was measuring.
        binLevel: binPercent ?? null,
        binStatus: bin.status,
        binDistanceCm: bin.distanceCm,
        binAlmostFull: bin.almostFull,
        binFull: bin.full,
        ultrasonic: ultrasonic ?? null,
        ultrasonicFault: ultrasonic_fault ?? null,
        sensorLink: sensor_link ?? null,
      });

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
