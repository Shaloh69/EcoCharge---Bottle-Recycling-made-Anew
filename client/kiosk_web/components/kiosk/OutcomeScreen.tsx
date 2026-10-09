"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconAlertTriangle,
  IconCheck,
  IconExclamationMark,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { VisitHeader } from "@/components/kiosk/VisitHeader";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";

/**
 * Every outcome screen on the kiosk (brief 16 §11b, rule K1): the mascot, one
 * warm sentence, one clear action, and a VISIBLE countdown - then it moves on
 * by itself. A tap may leave sooner; nothing waits forever. Before the redo,
 * /session/result and /session/bin-full waited for a tap indefinitely and a
 * sensor-fault screen was seen to stay put (docs/design-reference/KIOSK-EVENTS.md).
 *
 * Tones: `success` (a green check), `warn` (the person can fix it or wait),
 * `fault` (the machine's problem, never the person's - the copy says so).
 * Countdowns follow the matrix: 15 s when there is something to read and do,
 * 10 s for a machine fault.
 *
 * `onTimeout` decides where the screen goes when the countdown ends; failures
 * go home through leaveToStart (K2), a success to its receipt.
 */

export type OutcomeTone = "success" | "warn" | "fault";

const CREST = 840;
/** From `python brand/tools/place_mascot.py --crest 840 --scale 0.56`. */
const MASCOT = {
  buer: { left: 247, top: 350 },
  // The suit's fingertips touch the sheet line even in the source; far left
  // is the only place his cut stays hidden (clearance -0.5 px).
  easterEgg: { left: 10, top: 331 },
} as const;
const SCALE = 0.56;

export function OutcomeScreen({
  tone,
  title,
  sentence,
  detail,
  action,
  secondary,
  seconds,
  onTimeout,
  timeoutLabel,
  aside,
}: {
  tone: OutcomeTone;
  /** Big, short: "Bottle accepted!", "Let's try that again". */
  title: string;
  /** The one warm sentence (B7, B11). */
  sentence: string;
  /** Optional small second line: a number, a hint. */
  detail?: React.ReactNode;
  action: { label: string; icon?: React.ReactNode; onPress: () => void };
  /** A quiet second way out (a text link), never a second big button. */
  secondary?: { label: string; onPress: () => void };
  seconds: number;
  onTimeout: () => void;
  /** What happens at zero, in words: "Back to the start in", "Your receipt in". */
  timeoutLabel: string;
  /** A strip under the countdown (960 x 116): the guest nudge (prompt 19). */
  aside?: React.ReactNode;
}) {
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const [left, setLeft] = useState(seconds);
  const done = useRef(false);
  const onTimeoutRef = useRef(onTimeout);

  onTimeoutRef.current = onTimeout;

  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      const remain = Math.max(0, seconds * 1000 - (Date.now() - started));

      setLeft(Math.ceil(remain / 1000));
      if (remain === 0 && !done.current) {
        done.current = true;
        clearInterval(id);
        onTimeoutRef.current();
      }
    }, 200);

    return () => clearInterval(id);
  }, [seconds]);

  const m = mascot ?? "buer";
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const badge =
    tone === "success"
      ? "bg-ec-cta text-ec-on-cta"
      : tone === "warn"
        ? "bg-ec-warn text-ec-on-cta"
        : "bg-ec-danger text-ec-on-cta";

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
                      ? "Buer, the EcoCharge mascot"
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

        <VisitHeader />

        {/* The tone badge sits on the sheet's crest, in front of the waist */}
        <motion.div
          aria-hidden
          className={`pointer-events-none absolute flex items-center justify-center rounded-full ring-[14px] ring-ec-step ${badge}`}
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
          {tone === "success" ? (
            <IconCheck size={84} stroke={3} />
          ) : tone === "warn" ? (
            <IconExclamationMark size={84} stroke={3} />
          ) : (
            <IconAlertTriangle size={76} stroke={2.4} />
          )}
        </motion.div>

        <main className="pointer-events-none absolute inset-0">
          {/* Title, sentence and detail flow as one column: a title that wraps
              pushes the sentence down (a fixed top for each once put a wrapped
              "break" on top of the sentence). Faults interrupt a screen
              reader; everything else is polite. */}
          <div
            className="absolute inset-x-0 flex flex-col items-center px-16"
            role={tone === "fault" ? "alert" : "status"}
            style={{ top: 1040 }}
          >
            <motion.h1
              className="m-0 text-center font-welcome text-balance text-ec-heading"
              style={{
                fontSize: title.length > 24 ? 80 : title.length > 18 ? 92 : 112,
                fontWeight: 800,
                lineHeight: 1,
              }}
              transition={t(0.18)}
              variants={rise}
            >
              {title}
            </motion.h1>
            <motion.p
              className="m-0 text-center font-sans text-ec-ink"
              style={{
                maxWidth: 840,
                marginTop: 28,
                fontSize: 36,
                lineHeight: 1.35,
              }}
              transition={t(0.18)}
              variants={rise}
            >
              {sentence}
            </motion.p>
            {detail && (
              <motion.div
                className="flex justify-center"
                style={{ marginTop: 32 }}
                transition={t(0.18)}
                variants={rise}
              >
                {detail}
              </motion.div>
            )}
          </div>

          <motion.button
            className="pointer-events-auto absolute flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
            style={{
              left: 250,
              // 1560 left ~300 px of empty cream under a two-line
              // sentence; the block sits closer to what it answers now.
              top: 1450,
              width: 580,
              height: 104,
              gap: 16,
              fontSize: 36,
              fontWeight: 500,
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={() => {
              done.current = true;
              action.onPress();
            }}
          >
            {action.icon}
            {action.label}
          </motion.button>

          {secondary && (
            <motion.button
              className="pointer-events-auto absolute rounded-full font-label text-ec-muted underline decoration-2 underline-offset-8 outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:text-ec-text"
              style={{
                left: 290,
                top: 1574,
                width: 500,
                height: 72,
                fontSize: 30,
                fontWeight: 500,
              }}
              transition={t(0.18)}
              type="button"
              variants={rise}
              onClick={() => {
                done.current = true;
                secondary.onPress();
              }}
            >
              {secondary.label}
            </motion.button>
          )}

          <motion.p
            className="absolute inset-x-0 m-0 flex items-center justify-center font-sans text-ec-muted"
            style={{ top: secondary ? 1680 : 1602, gap: 14, fontSize: 28 }}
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
              {/* The sweep animates; with reduced motion the CSS turns it off
                  and this offset, stepped from the seconds left, shows instead
                  (the sweep would collapse to its end: an empty ring). In CSS,
                  not useReducedMotion - the server can't know the setting, and
                  a class that differs at hydration is never patched. */}
              <circle
                className="countdown-sweep stroke-ec-cta"
                cx={22}
                cy={22}
                fill="none"
                r={18}
                strokeDasharray={113.1}
                strokeDashoffset={113.1 * (1 - left / seconds)}
                strokeLinecap="round"
                strokeWidth={5}
                style={{
                  animationDuration: `${seconds}s`,
                  ["--sweep-length" as string]: "113.1",
                }}
                transform="rotate(-90 22 22)"
              />
            </svg>
            <span>
              {timeoutLabel}{" "}
              <span
                className="font-label text-ec-heading tabular-nums"
                style={{ fontWeight: 600 }}
              >
                {left} s
              </span>
            </span>
          </motion.p>

          {aside && (
            <motion.div
              className="pointer-events-auto absolute"
              style={{ left: 60, top: 1744 }}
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
