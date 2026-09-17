"use client";
import type { BinStatus } from "@/lib/api";

import { motion } from "framer-motion";
import { AlertTriangle, Trash2 } from "lucide-react";

import { fmt, useI18n } from "@/lib/i18n";

/**
 * "The bin is nearly full" — the warning tier between a normal deposit and the
 * hard cutoff at `/session/bin-full`.
 *
 * Why it exists (2026-09-14, user request: "the BIN design if the kiosk is
 * almost full"). The kiosk had exactly two bin states: fine, and a full-screen
 * refusal at >= 95%. Nothing in between. A person who walked up with a bag of
 * bottles got no warning at all until a deposit was rejected outright, which
 * is the worst moment to learn it.
 *
 * Register, per `02-design-mandate.md` SS2's status convention and matching
 * the bin-full screen: amber, not red. Nothing is broken and nothing the user
 * did is wrong — deposits still work. It informs, it does not block, and it
 * never takes over the screen the way the >= 95% cutoff does.
 *
 * It deliberately renders NOTHING when the level is unknown. The ultrasonics
 * on this kiosk currently return the no-echo timeout value, so a banner driven
 * by a naive `level ?? 0` would either scream constantly or stay silent on a
 * genuinely full bin. No data means no claim.
 */
export function BinAlmostFullBanner({
  level,
  status,
  almostFull,
}: {
  level: number | null;
  status: BinStatus;
  almostFull: boolean;
}) {
  const { m } = useI18n();

  if (level === null || status !== "ok" || !almostFull) return null;

  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      initial={{ opacity: 0, y: -8 }}
      role="status"
      style={{
        background: "#FFFBEB",
        border: "2px solid #FDE68A",
        borderRadius: 22,
        padding: "20px 24px",
        display: "flex",
        alignItems: "center",
        gap: 18,
      }}
      transition={{ duration: 0.3 }}
    >
      <span
        aria-hidden="true"
        className="flex items-center justify-center rounded-full"
        style={{
          width: 62,
          height: 62,
          background: "#FEF3C7",
          color: "#B45309",
          flexShrink: 0,
        }}
      >
        <AlertTriangle size={32} strokeWidth={2.5} />
      </span>

      <div style={{ flex: 1, minWidth: 0 }}>
        <p
          className="font-extrabold"
          style={{ color: "#7C4A02", fontSize: 26, lineHeight: 1.25 }}
        >
          {fmt(m.bin.almostFullTitle, { level })}
        </p>
        <p style={{ color: "#8A5A12", fontSize: 20, lineHeight: 1.4 }}>
          {m.bin.almostFullBody}
        </p>
      </div>

      {/* A small filled bin, so the state reads at a glance from standing
          distance without needing the sentence. */}
      <div
        aria-hidden="true"
        style={{
          position: "relative",
          width: 46,
          height: 56,
          borderRadius: 8,
          border: "3px solid #B45309",
          overflow: "hidden",
          flexShrink: 0,
          display: "flex",
          flexDirection: "column-reverse",
          background: "#FFFFFF",
        }}
      >
        <div
          style={{ width: "100%", height: `${level}%`, background: "#D97706" }}
        />
        <Trash2
          size={22}
          strokeWidth={2.5}
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            color: "#7C4A02",
            opacity: 0.55,
          }}
        />
      </div>
    </motion.div>
  );
}
