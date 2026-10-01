import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import appConfigRouter from "./appConfig";
import { config } from "../config";

// Covers the mobile app's launch-time update gate (see
// client/flutter_app/lib/services/app_version_service.dart). The Flutter side
// fails open on any bad response, so the failure mode this guards against is
// the quiet one: the endpoint still answering 200 but stopping to include the
// fields the gate reads, which would silently disable the gate everywhere
// instead of breaking visibly.

function makeApp() {
  const app = express();
  app.use("/api/app-config", appConfigRouter);
  return app;
}

describe("GET /api/app-config", () => {
  it("is public — no auth token required", async () => {
    const res = await request(makeApp()).get("/api/app-config");
    expect(res.status).toBe(200);
  });

  it("returns the three fields the Flutter gate reads", async () => {
    const res = await request(makeApp()).get("/api/app-config");
    expect(res.body).toHaveProperty("min_version");
    expect(res.body).toHaveProperty("latest_version");
    expect(res.body).toHaveProperty("download_url");
    expect(typeof res.body.min_version).toBe("string");
    expect(typeof res.body.latest_version).toBe("string");
  });

  it("reports the configured versions", async () => {
    const res = await request(makeApp()).get("/api/app-config");
    expect(res.body.min_version).toBe(config.MIN_APP_VERSION);
    expect(res.body.latest_version).toBe(config.LATEST_APP_VERSION);
  });

  it("leaks nothing secret — the response carries only version metadata", async () => {
    const res = await request(makeApp()).get("/api/app-config");
    const body = JSON.stringify(res.body).toLowerCase();
    for (const forbidden of ["secret", "jwt", "api_key", "apikey", "password", "database_url"]) {
      expect(body).not.toContain(forbidden);
    }
    // An exact allowlist, not a subset check, so adding a field to this
    // public unauthenticated endpoint is always a deliberate act. `kiosk_url`
    // was added 2026-09-17 and judged safe: it is a Cloudflare quick-tunnel
    // hostname that already serves the kiosk UI to anyone who loads it, the
    // kiosk requires a session for anything that touches an account, and the
    // kiosk PC needs to DISCOVER it at boot because these hostnames rotate on
    // every restart. Nothing here is a credential. Think before extending it.
    // `website_url` added 2026-10-01: the public website's main page, which
    // the kiosk's "No app yet?" QR encodes. Public by definition.
    expect(Object.keys(res.body).sort()).toEqual([
      "download_url",
      "kiosk_url",
      "latest_version",
      "min_version",
      "website_url",
    ]);
  });

  it("never exposes an internal address through kiosk_url", async () => {
    // The kiosk URL is browser-facing. If it were ever set to a localhost or
    // Tailscale address it would be useless to a phone and would advertise
    // internal topology, so keep the two classes of address distinct - the
    // same split CLAUDE.md draws between browser-facing and server-side URLs.
    const res = await request(makeApp()).get("/api/app-config");
    const url: string = res.body.kiosk_url ?? "";

    if (url) {
      expect(url).not.toMatch(/localhost|127\.0\.0\.1|desktop-gklhcri|100\.\d+\.\d+\.\d+/);
    }
  });
});
