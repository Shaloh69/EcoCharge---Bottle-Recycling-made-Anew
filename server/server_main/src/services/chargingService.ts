import prisma from "../prisma";
import { getSettings, n } from "./settingsService";
import { queueCommand } from "./commandService";
import { log } from "../logger";

/**
 * The TIME allowance a session buys. Energy is metered live instead
 * (loadMeteringService.ts), and the session ends at whichever runs out first.
 *
 * Fixed 2026-09-13. This used to derive the duration from ONE port reading
 * taken at start - before activate_port had even been queued, so of a port
 * with its relay OFF. A real sensor reads ~0 there (so it silently fell back
 * to time); the unwired sensors read ~170 V x 7 A = 1,200 W of noise, which
 * with 5 Wh per credit bought about FIFTEEN SECONDS of charging per credit.
 * The reading is still recorded as `wattSnapshot` for the audit trail.
 */
export async function calcDurationSeconds(
  kioskId: number,
  portNumber: number,
  credits: number,
): Promise<{ durationSeconds: number; wattSnapshot: number | null }> {
  const s = await getSettings();
  const latest = await prisma.deviceTelemetry.findFirst({
    where: { kioskId },
    orderBy: { timestamp: "desc" },
  });

  let wattSnapshot: number | null = null;
  if (latest?.portData) {
    try {
      const ports: Array<{ port?: number; watts?: number }> = JSON.parse(
        latest.portData,
      );
      const port = ports.find((p) => p.port === portNumber);
      if (typeof port?.watts === "number") wattSnapshot = port.watts;
    } catch {
      /* audit-only field; a bad row must not block a session */
    }
  }

  const durationSeconds = Math.min(
    credits * n(s, "base_minutes_per_credit") * 60,
    n(s, "max_charging_seconds"),
  );
  return { durationSeconds, wattSnapshot };
}

// ── Stale-session reconciliation ──────────────────────────────────────────────
// The ESP32 boots with every relay OFF (fail-safe, relay_control.c). If it
// reboots or drops offline mid-session, nothing is physically charging, but
// the ChargingSession would stay "active" forever — the normal auto-expiry
// only runs on telemetry POSTs, which an offline device can't send. This
// sweep closes those sessions as "error" and queues a deactivate_port so a
// device that lost WiFi without rebooting (relay possibly still on) shuts
// the port off when it reconnects. Command TTL expires it otherwise.

const DEVICE_OFFLINE_MS = 2 * 60 * 1000; // matches the admin offline alert

export async function reconcileStaleSessions(): Promise<void> {
  const cutoff = new Date(Date.now() - DEVICE_OFFLINE_MS);

  const stale = await prisma.chargingSession.findMany({
    where: {
      status: "active",
      kiosk: { OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: cutoff } }] },
    },
    include: { kiosk: { select: { name: true, lastSeenAt: true } } },
  });

  for (const session of stale) {
    log.chargingWarn(
      `Session #${session.id} — kiosk #${session.kioskId} ("${session.kiosk.name}") ` +
        `offline since ${session.kiosk.lastSeenAt?.toISOString() ?? "never"}, ` +
        `marking session error`,
    );
    await prisma.chargingSession.update({
      where: { id: session.id },
      data: {
        status: "error",
        endReason: "device_offline",
        endedAt: new Date(),
      },
    });
    await queueCommand(session.kioskId, "deactivate_port", {
      port: session.portNumber,
    });
  }
}

export function startStaleSessionSweep(intervalMs = 60_000): void {
  setInterval(() => {
    reconcileStaleSessions().catch((err) =>
      log.error("Charging", `Stale-session sweep failed: ${err}`),
    );
  }, intervalMs).unref();
  log.startup(
    `Stale-session sweep running every ${intervalMs / 1000}s (offline threshold ${DEVICE_OFFLINE_MS / 1000}s)`,
  );
}
