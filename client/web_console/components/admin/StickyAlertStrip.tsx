"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import s from "./sticky-alert-strip.module.css";
import { useAdminLive } from "./shell/AdminLive";

/**
 * Shown when any kiosk is offline or a bin is >= 95% (mandate §3): red, and it
 * does not auto-dismiss. It reads the shell's shared alerts poll instead of
 * running its own.
 *
 * "critical" = bin >= 95%, "high" = kiosk offline: exactly the two conditions
 * the mandate names. ("error"/"warning" never occur in the real payload: a
 * filter on them once matched nothing, so the strip never fired for the one
 * real offline kiosk it exists to flag. Fixed 2026-08-11.)
 */
export function StickyAlertStrip() {
  const { alerts } = useAdminLive();
  const urgent = (alerts ?? []).filter(
    (a) => a.severity === "critical" || a.severity === "high",
  );

  if (urgent.length === 0) return null;

  const first = urgent[0];

  return (
    <div className={s.strip} role="alert">
      <TriangleAlert aria-hidden size={18} strokeWidth={1.75} />
      <p className={s.text}>
        {urgent.length === 1
          ? first.message
          : `${urgent.length} kiosks need attention. ${first.message}`}
      </p>
      <Link className={s.link} href="/dashboard/alerts">
        See alerts
      </Link>
    </div>
  );
}
