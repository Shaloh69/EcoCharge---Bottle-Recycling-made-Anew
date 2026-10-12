import { config } from "./config";
import { createApp, allowedOrigins } from "./app";
import { printBanner, log } from "./logger";
import { runMigrations } from "./startup";
import { startStaleSessionSweep } from "./services/chargingService";
import { startGuestExpirySweep } from "./services/guestAccountService";
import { recoverDatasetSessions, startDatasetLoop } from "./services/datasetService";

const app = createApp();

// ── Start — bind port first so Render detects it, then migrate + seed ─────────
app.listen(config.PORT, () => {
  printBanner(config.PORT, config.NODE_ENV, allowedOrigins);
});

runMigrations()
  .then(() => {
    startStaleSessionSweep();
    startGuestExpirySweep();
    startDatasetLoop();
    void recoverDatasetSessions().catch((e) => log.error("Startup", `dataset recovery: ${e}`));
    log.startup("Ready ✔");
  })
  .catch((err) => {
    log.error("Startup", `Fatal error: ${err}`);
    process.exit(1);
  });
