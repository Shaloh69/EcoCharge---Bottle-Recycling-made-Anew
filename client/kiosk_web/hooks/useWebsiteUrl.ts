"use client";
import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "";

/**
 * The public website's MAIN page, for every "get the app" QR on the kiosk
 * (user, 2026-10-01: never the APK or /download). Read at runtime from
 * /api/app-config, so a tunnel rotation never needs a kiosk rebuild. Null
 * until known, or if the API has no website configured.
 */
export function useWebsiteUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(`${API}/api/app-config`);

        if (!res.ok) return;
        const cfg = await res.json();
        // An older API has no website_url: the download link's site root.
        const site: string =
          cfg.website_url ||
          (cfg.download_url ?? "").replace(/\/download\/?$/, "");

        if (!cancelled && site) setUrl(site);
      } catch {
        /* a missing link only hides the QR */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return url;
}
