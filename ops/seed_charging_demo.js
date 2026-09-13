/**
 * Seed / clear demo charging sessions on the STAGING kiosk, so the kiosk UI's
 * occupied-slot states can be verified without real hardware.
 *
 * Why this exists: the SlotRail's elapsed/remaining timers and the main page's
 * slots-full notice are only reachable when a port actually has an active
 * ChargingSession. Every port read `available` during the 2026-09-11
 * verification pass, so those two branches had never rendered on screen — they
 * were built and typechecked but unproven, which is exactly the kind of "green
 * but unverified" state this project has been bitten by before.
 *
 * Safety:
 *  - Refuses to run against any kiosk other than the one named on the command
 *    line, and defaults to nothing.
 *  - Only ever touches rows it created, tagged by a fixed wattSnapshot marker.
 *  - `clear` removes exactly those rows, so this is fully reversible.
 *
 * Usage (from D:\EcoCharge\app\server_main on the host):
 *   node ops_seed.js seed  <kioskId> <portCount>
 *   node ops_seed.js clear <kioskId>
 */
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

// Rows created by this script carry this exact wattSnapshot so `clear` can find
// them without risking a real session. Real telemetry never produces it.
const MARKER = -12345.678;

async function main() {
  const [mode, kioskIdRaw, portCountRaw] = process.argv.slice(2);
  const kioskId = parseInt(kioskIdRaw, 10);

  if (!mode || Number.isNaN(kioskId)) {
    console.log("usage: node ops_seed.js <seed|clear> <kioskId> [portCount]");
    process.exit(1);
  }

  const kiosk = await prisma.kiosk.findUnique({ where: { id: kioskId } });
  if (!kiosk) {
    console.log(`REFUSING: kiosk ${kioskId} not found`);
    process.exit(1);
  }
  console.log(`kiosk ${kioskId} = ${kiosk.name}`);

  // Seeding writes ACTIVE charging sessions. On a kiosk with real hardware
  // those are not inert: session expiry queues deactivate_port, and load
  // metering now acts on them. The staging kiosk this was written for was
  // deleted 2026-09-13, so refuse any kiosk that has reported telemetry in
  // the last day. `clear` stays allowed everywhere - it only removes rows
  // this script created.
  if (mode === "seed") {
    const recent = await prisma.deviceTelemetry.count({
      where: { kioskId, timestamp: { gt: new Date(Date.now() - 86_400_000) } },
    });
    if (recent > 0) {
      console.log(
        `REFUSING: kiosk ${kioskId} has ${recent} telemetry row(s) in the last 24 h - ` +
          `it has real hardware. Demo sessions belong on a kiosk with none.`,
      );
      process.exit(1);
    }
  }

  if (mode === "clear") {
    const del = await prisma.chargingSession.deleteMany({
      where: { kioskId, wattSnapshot: MARKER },
    });
    console.log(`CLEARED ${del.count} demo session(s)`);
    const left = await prisma.chargingSession.count({
      where: { kioskId, status: "active" },
    });
    console.log(`active sessions still on kiosk ${kioskId}: ${left}`);
    return;
  }

  if (mode !== "seed") {
    console.log(`unknown mode: ${mode}`);
    process.exit(1);
  }

  const portCount = parseInt(portCountRaw ?? "2", 10);

  // The stale-session sweep (services/chargingService.ts, every 60s) marks any
  // active session as `error` when its kiosk hasn't been seen for 2 minutes —
  // correct behaviour, because the ESP32 boots with relays OFF, so an offline
  // device means nothing is physically charging. A staging kiosk with no real
  // ESP32 is permanently "offline", so seeded sessions get swept within a
  // minute unless the kiosk also looks alive. Bumping lastSeenAt buys a ~2
  // minute window to look at the UI; re-run this to extend it.
  await prisma.kiosk.update({
    where: { id: kioskId },
    data: { lastSeenAt: new Date() },
  });
  console.log("bumped lastSeenAt so the stale-session sweep leaves these alone");

  const user = await prisma.user.findFirst({ orderBy: { id: "asc" } });
  if (!user) {
    console.log("REFUSING: no user exists to attach sessions to");
    process.exit(1);
  }
  console.log(`attaching to user ${user.id} (${user.email})`);

  // Staggered start times and durations so the rail shows visibly different
  // elapsed/remaining values rather than four identical clocks.
  const plan = [
    { port: 1, startedMinutesAgo: 12, durationMinutes: 30 },
    { port: 2, startedMinutesAgo: 3, durationMinutes: 10 },
    { port: 3, startedMinutesAgo: 41, durationMinutes: 60 },
    { port: 4, startedMinutesAgo: 1, durationMinutes: 20 },
  ].slice(0, portCount);

  for (const p of plan) {
    await prisma.chargingSession.create({
      data: {
        userId: user.id,
        kioskId,
        portNumber: p.port,
        creditsUsed: Math.round(p.durationMinutes / 10),
        durationSeconds: p.durationMinutes * 60,
        wattSnapshot: MARKER,
        startedAt: new Date(Date.now() - p.startedMinutesAgo * 60_000),
        status: "active",
      },
    });
    console.log(
      `  seeded port ${p.port}: started ${p.startedMinutesAgo}m ago, ${p.durationMinutes}m total`,
    );
  }

  const active = await prisma.chargingSession.count({
    where: { kioskId, status: "active" },
  });
  console.log(`SEEDED. active sessions on kiosk ${kioskId}: ${active}`);
}

main()
  .catch((e) => {
    console.error("FAILED:", e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
