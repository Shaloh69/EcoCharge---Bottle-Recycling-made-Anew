"use client";
import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { IconCheck, IconDoorExit } from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { RECEIPT_RETURN_S } from "@/hooks/useVisitEnd";
import { leaveToStart } from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { playLine } from "@/lib/speech";

/**
 * The end of a visit - both receipts (redo 2026-09-20). References: deck
 * pages 18/30/32/38 (a check badge, an illustrated paper receipt with the
 * visit's summary, and a "Thank You" action).
 *
 * The visit is ALREADY over when this shows (hooks/useVisitEnd, brief §11b
 * K2): the caller snapshots what it needs, then the session is ended at once,
 * so a person who walks away from a receipt leaves nothing behind. "Done" and
 * the countdown both land on /start. There is deliberately no visit header -
 * there is no visit left to be signed in to.
 */

const CREST = 840;
/** Same boxes as OutcomeScreen (same crest and scale; place_mascot.py). */
const MASCOT = {
  buer: { left: 247, top: 350 },
  easterEgg: { left: 10, top: 331 },
} as const;
const SCALE = 0.56;

export interface ReceiptLine {
  label: string;
  value: React.ReactNode;
  /** The line the receipt is about, set larger. */
  strong?: boolean;
}

export function ReceiptScreen({
  firstName,
  lines,
  note,
  secondsLeft,
  aside,
}: {
  firstName: string | null;
  lines: ReceiptLine[];
  /** One short line under the receipt ("Your phone is charging in slot 2"). */
  note?: string;
  secondsLeft: number;
  /** A 960 x 116 strip in the column's flow, after the countdown: the guest nudge (prompt 19). */
  aside?: React.ReactNode;
}) {
  const mascot = useMascot();
  const spoke = useRef(false);

  // The visit is over: one goodbye, in this screen's voice (V3/V4).
  useEffect(() => {
    if (!mascot || spoke.current) return;
    spoke.current = true;
    playLine("goodbye", mascot === "easterEgg" ? "easterEgg" : "buer");
  }, [mascot]);
  const reduce = useReducedMotion();
  const m = mascot ?? "buer";
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const when = new Date().toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <KioskStage className="bg-ec-ground">
      <motion.div
        animate={mascot ? "shown" : "hidden"}
        className="absolute inset-0 text-ec-ink"
        initial="hidden"
        transition={{ staggerChildren: reduce ? 0 : 0.02 }}
      >
        <SheetBackdrop
          between={
            <motion.div
              className="pointer-events-none absolute"
              style={{
                left: MASCOT[m].left,
                top: MASCOT[m].top,
                width: box.w * SCALE,
                height: box.h * SCALE,
              }}
              transition={t(0.2)}
              variants={{
                hidden: { opacity: 0, y: 30 },
                shown: { opacity: 1, y: 0 },
              }}
            >
              {mascot && (
                <img
                  alt={
                    m === "buer"
                      ? "Buer, the EcoCharge mascot, saying thank you"
                      : "The EcoCharge mascot, a man in a suit"
                  }
                  className="mascot-bob block h-full w-full"
                  src={`/brand/${m === "buer" ? "mascot-default.webp" : "mascot-easter-egg.webp"}`}
                />
              )}
            </motion.div>
          }
          crest={CREST}
        />

        <img
          alt="EcoCharge"
          className="pointer-events-none absolute select-none"
          src="/brand/ecocharge-logo.svg"
          style={{ left: 60, top: 44, width: 300, height: 88 }}
        />

        <motion.div
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center rounded-full bg-ec-cta text-ec-on-cta ring-[14px] ring-ec-step"
          style={{ left: 540 - 72, top: CREST - 60, width: 144, height: 144 }}
          transition={
            reduce
              ? { duration: 0 }
              : { type: "spring", bounce: 0.45, duration: 0.4 }
          }
          variants={{
            hidden: { opacity: 0, scale: 0.5 },
            shown: { opacity: 1, scale: 1 },
          }}
        >
          <IconCheck size={84} stroke={3} />
        </motion.div>

        {/* One column, so a longer receipt pushes the rest down, not into it */}
        <main
          className="pointer-events-none absolute inset-x-0 flex flex-col items-center"
          // With a guest nudge under it the column starts higher and its gaps
          // close a little, so a four-line receipt still ends on screen.
          style={{ top: aside ? 944 : 1000 }}
        >
          <motion.h1
            className="m-0 text-center font-welcome text-ec-heading"
            style={{ fontSize: 96, fontWeight: 800, lineHeight: 1 }}
            transition={t(0.18)}
            variants={rise}
          >
            {firstName ? `Thank you, ${firstName}!` : "Thank you!"}
          </motion.h1>

          {/* The paper receipt (deck 18/30/32/38), with a torn edge */}
          <motion.section
            aria-label="Receipt"
            style={{
              width: 680,
              marginTop: 16,
              filter: "drop-shadow(var(--shadow-soft))",
            }}
            transition={t(0.2)}
            variants={{
              hidden: { opacity: 0, y: -24 },
              shown: { opacity: 1, y: 0 },
            }}
          >
            <div
              className="rounded-t-[28px] bg-ec-panel"
              style={{ padding: "30px 40px 18px" }}
            >
              <dl className="m-0">
                {lines.map((l) => (
                  <div
                    key={l.label}
                    className="flex items-baseline justify-between border-b-2 border-dashed border-ec-line"
                    style={{ padding: "12px 0", gap: 20 }}
                  >
                    <dt
                      className="font-sans text-ec-muted"
                      style={{ fontSize: 26 }}
                    >
                      {l.label}
                    </dt>
                    <dd
                      className="m-0 text-right font-label text-ec-heading tabular-nums"
                      style={{ fontSize: l.strong ? 40 : 30, fontWeight: 600 }}
                    >
                      {l.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <p
                className="m-0 text-center font-mono text-ec-muted"
                style={{ fontSize: 20, marginTop: 14 }}
              >
                {when} · EcoCharge kiosk
              </p>
            </div>
            <svg
              aria-hidden
              className="block"
              height={22}
              preserveAspectRatio="none"
              viewBox="0 0 680 22"
              width={680}
            >
              <path
                className="fill-ec-panel"
                d={`M0 0 H680 V2 ${Array.from({ length: 17 }, (_, k) => `L${680 - k * 40 - 20} 22 L${680 - (k + 1) * 40} 2`).join(" ")} Z`}
              />
            </svg>
          </motion.section>

          {note && (
            <motion.p
              className="m-0 text-center font-label text-ec-label"
              style={{ marginTop: aside ? 18 : 28, fontSize: 32, fontWeight: 500 }}
              transition={t(0.18)}
              variants={rise}
            >
              {note}
            </motion.p>
          )}

          <motion.button
            className="pointer-events-auto flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
            style={{
              marginTop: aside ? 24 : 36,
              width: 500,
              height: 104,
              gap: 16,
              fontSize: 36,
              fontWeight: 500,
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={() => void leaveToStart()}
          >
            <IconDoorExit aria-hidden size={40} stroke={2.2} />
            Done
          </motion.button>

          <motion.p
            className="m-0 flex items-center justify-center font-sans text-ec-muted"
            style={{ marginTop: aside ? 16 : 28, gap: 14, fontSize: 28 }}
            transition={t(0.18)}
            variants={rise}
          >
            <svg aria-hidden height={44} viewBox="0 0 44 44" width={44}>
              <circle
                className="stroke-ec-step"
                cx={22}
                cy={22}
                fill="none"
                r={18}
                strokeWidth={5}
              />
              <circle
                className="stroke-ec-cta"
                cx={22}
                cy={22}
                fill="none"
                r={18}
                strokeDasharray={113.1}
                strokeDashoffset={113.1 * (1 - secondsLeft / RECEIPT_RETURN_S)}
                strokeLinecap="round"
                strokeWidth={5}
                style={{
                  transition: reduce ? "none" : "stroke-dashoffset 1s linear",
                }}
                transform="rotate(-90 22 22)"
              />
            </svg>
            <span>
              Back to the start in{" "}
              <span
                className="font-label text-ec-heading tabular-nums"
                style={{ fontWeight: 600 }}
              >
                {secondsLeft} s
              </span>
            </span>
          </motion.p>

          {aside && (
            <motion.div
              className="pointer-events-auto"
              style={{ marginTop: 16 }}
              transition={t(0.18)}
              variants={rise}
            >
              {aside}
            </motion.div>
          )}
        </main>
      </motion.div>
    </KioskStage>
  );
}
