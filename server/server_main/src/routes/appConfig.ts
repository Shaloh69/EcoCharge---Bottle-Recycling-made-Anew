import { Router, Request, Response } from "express";
import { config } from "../config";

const router = Router();

/**
 * GET /api/app-config
 *
 * Public, unauthenticated, deliberately tiny. The mobile app calls this on
 * launch — before login — to decide whether it may run at all, so it must not
 * require a token and must not depend on the database being reachable.
 *
 * Nothing secret goes in this response. It is world-readable.
 */
// The public website's main page. The kiosk's "No app yet?" QR points HERE,
// not at the APK or /download (user, 2026-10-01): a first-timer should land
// on the site that explains EcoCharge and offers the download, rather than
// have a phone silently start fetching a file it may refuse to install.
// Falls back to APP_DOWNLOAD_URL minus /download, like pairingUrl.ts.
function websiteUrl(): string {
  return (config.WEBSITE_URL || config.APP_DOWNLOAD_URL.replace(/\/download\/?$/, "")).replace(/\/+$/, "");
}

router.get("/", (_req: Request, res: Response) => {
  res.json({
    min_version: config.MIN_APP_VERSION,
    latest_version: config.LATEST_APP_VERSION,
    download_url: config.APP_DOWNLOAD_URL,
    kiosk_url: config.KIOSK_URL,
    website_url: websiteUrl(),
  });
});

export default router;
