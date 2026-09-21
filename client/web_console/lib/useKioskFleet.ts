"use client";

import { useCallback, useEffect, useState } from "react";

import { useAdminEvents } from "@/components/admin/shell/AdminLive";
import { admin, type Kiosk } from "@/lib/api";
import { shownStatus } from "@/lib/format";

/**
 * The fleet as the console should SHOW it, shared by every page that lists
 * kiosks: the list from the API, the live bin levels from the feed (they win
 * over the list), and the "seen" times from that feed, because telemetry is
 * proof of life and outranks a `status` column nobody has updated (seen live
 * 2026-09-22: "online" for a kiosk last heard from 22 hours earlier).
 */
export function useKioskFleet() {
  const [kiosks, setKiosks] = useState<Kiosk[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [bins, setBins] = useState<Record<number, number | null>>({});
  const [seen, setSeen] = useState<Record<number, number>>({});
  const [now, setNow] = useState(() => Date.now());

  // Re-judge "seen a while ago" as time passes, even if nothing else changes.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(id);
  }, []);

  const reload = useCallback(() => {
    setFailed(false);

    return admin
      .kiosks()
      .then(setKiosks)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useAdminEvents((event) => {
    if (event.type === "telemetry" && event.kioskId != null) {
      setBins((prev) => ({
        ...prev,
        [event.kioskId!]: event.binLevel ?? null,
      }));
      setSeen((prev) => ({ ...prev, [event.kioskId!]: Date.now() }));
    }
  });

  // `last_seen_at` is NULL in the database for a kiosk that has never reported,
  // and Date.parse(null) is NaN: 0 means "never" all the way down.
  const seenMs = (k: Kiosk) =>
    Math.max(Date.parse(k.last_seen_at ?? "") || 0, seen[k.id] ?? 0);

  /** Status as shown: silence beyond the server's own alert threshold wins. */
  const shown = (k: Kiosk) => shownStatus(k.status, seenMs(k), now);

  /** Bin level: the live figure if the feed has one, else the list's. */
  const level = (k: Kiosk) => (k.id in bins ? bins[k.id] : k.bin_level);

  /** When the console last heard from it: the later of the API and the feed. */
  const lastSeen = (k: Kiosk) => {
    const t = seenMs(k);

    return t ? new Date(t).toISOString() : null;
  };

  return { kiosks, failed, reload, shown, level, lastSeen };
}
