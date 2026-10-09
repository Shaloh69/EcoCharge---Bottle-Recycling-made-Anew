"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import QRCode from "react-qr-code";
import {
  IconArrowRight,
  IconCamera,
  IconCheck,
  IconPencil,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { useWebsiteUrl } from "@/hooks/useWebsiteUrl";
import { leaveToStart } from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { takeReveal } from "@/lib/guestReveal";
import { useMascot } from "@/lib/mascot";

/**
 * Kiosk /guest/new - a new guest's number and PIN, shown ONCE (prompt 19,
 * user 2026-10-03; KIOSK-EVENTS.md H5). The account was made on /guest when
 * "No PIN code yet?" was pressed; this person's visit has already begun.
 *
 * Template: jhaals/yopass (Apache-2.0), the one-time-secret app's "secret
 * stored" screen - a checked heading, an amber "Remember" callout that the
 * secret can be seen once, then labelled value blocks, each with a caption.
 *
 * The number and PIN come from module memory (lib/guestReveal.ts), never
 * storage: a reload finds nothing and says the PIN was shown once. A person
 * who walks away must not leave a PIN on a public screen, so a visible
 * two-minute countdown ends the visit (K1/K2), whatever the idle timer does.
 * D4: there is no PIN recovery, and the screen says so plainly.
 */

const CREST = 600;
const SCALE = 0.4;
/** `python brand/tools/place_mascot.py --scale 0.40 --crest 600`. */
const LAYOUT = {
  buer: { left: 560, top: 271, textSide: "left" },
  easterEgg: { left: 20, top: 267, textSide: "right" },
} as const;
const CLEAR_AFTER_S = 120;

type Reveal = ReturnType<typeof takeReveal>;

export default function GuestNewPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const site = useWebsiteUrl();

  // Read once, after mount: module memory, and gone after the first read.
  const [reveal, setReveal] = useState<Reveal | "none" | null>(null);
  const [left, setLeft] = useState(CLEAR_AFTER_S);

  useEffect(() => {
    const got = takeReveal();

    // React's dev StrictMode runs this effect twice on one mount; the second
    // run finds the hand-off already taken, and must keep the first's value
    // rather than report "already shown".
    setReveal((prev) => (prev && prev !== "none" ? prev : (got ?? "none")));
  }, []);

  useEffect(() => {
    if (!reveal || reveal === "none") return;
    const started = Date.now();
    const id = setInterval(() => {
      const l = Math.max(
        0,
        CLEAR_AFTER_S - Math.floor((Date.now() - started) / 1000),
      );

      setLeft(l);
      if (l === 0) {
        clearInterval(id);
        void leaveToStart();
      }
    }, 250);

    return () => clearInterval(id);
  }, [reveal]);

  if (reveal === "none") {
    return (
      <OutcomeScreen
        action={{
          label: "Continue",
          icon: <IconArrowRight aria-hidden size={40} stroke={2.2} />,
          onPress: () => router.push("/session"),
        }}
        seconds={15}
        sentence="For your safety, a new PIN is shown only once. You're still signed in — carry on recycling."
        timeoutLabel="Continuing in"
        title="Already shown"
        tone="warn"
        onTimeout={() => router.push("/session")}
      />
    );
  }

  const m = mascot ?? "buer";
  const lay = LAYOUT[m];
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const right = lay.textSide === "right";
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const r = reveal ?? null;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <KioskStage className="bg-ec-ground">
      <motion.div
        animate={mascot && r ? "shown" : "hidden"}
        className="absolute inset-0 text-ec-ink"
        initial="hidden"
        transition={{ staggerChildren: reduce ? 0 : 0.03 }}
      >
        <SheetBackdrop
          between={
            <motion.div
              className="pointer-events-none absolute"
              style={{
                left: lay.left,
                top: lay.top,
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
                    mascot === "buer"
                      ? "Buer, the EcoCharge mascot, cheering you on"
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

        <main>
          {/* Yopass's checked heading */}
          <motion.div
            className={`absolute flex flex-col ${right ? "items-end text-right" : ""}`}
            style={{
              ...(right ? { right: 64 } : { left: 64 }),
              top: 176,
              width: 500,
            }}
            transition={t(0.2)}
            variants={rise}
          >
            <motion.span
              aria-hidden
              className="flex items-center justify-center rounded-full bg-ec-cta text-ec-on-cta ring-[10px] ring-ec-step"
              style={{ width: 84, height: 84 }}
              transition={
                reduce
                  ? { duration: 0 }
                  : { type: "spring", bounce: 0.45, duration: 0.4 }
              }
              variants={{
                hidden: { scale: 0.5, opacity: 0 },
                shown: { scale: 1, opacity: 1 },
              }}
            >
              <IconCheck size={50} stroke={3} />
            </motion.span>
            <h1
              className="m-0 font-welcome text-ec-heading"
              style={{
                fontSize: 100,
                fontWeight: 800,
                lineHeight: 0.95,
                marginTop: 24,
              }}
            >
              You&apos;re in!
            </h1>
            <p
              className="m-0 font-sans text-ec-ink"
              style={{ fontSize: 30, lineHeight: 1.35, marginTop: 14 }}
            >
              This guest account is yours alone. Here are its number and PIN.
            </p>
          </motion.div>

          {/* Yopass's amber "Remember" callout */}
          <motion.section
            aria-label="Remember"
            className="absolute flex items-center rounded-[32px] bg-ec-warn-surface text-ec-warn-ink"
            role="note"
            style={{
              left: 60,
              width: 960,
              top: 656,
              height: 150,
              padding: "0 36px",
              gap: 26,
            }}
            transition={t(0.2)}
            variants={rise}
          >
            <span aria-hidden className="flex shrink-0" style={{ gap: 6 }}>
              <IconPencil size={52} stroke={2.2} />
              <IconCamera size={52} stroke={2.2} />
            </span>
            <span>
              <span
                className="block font-label"
                style={{ fontSize: 36, fontWeight: 600 }}
              >
                Write these down or take a photo
              </span>
              <span
                className="block font-sans"
                style={{ fontSize: 26, lineHeight: 1.35, marginTop: 4 }}
              >
                The PIN is shown only this once, and it can&apos;t be recovered.
              </span>
            </span>
          </motion.section>

          {/* The two values, Yopass's labelled blocks */}
          {r && (
            <>
              <ValueBlock
                caption="Type this first, on the guest sign-in screen."
                label="Guest number"
                rise={rise}
                t={t}
                top={838}
                value={r.guest_number}
              />
              <ValueBlock
                caption="Keep it to yourself — it unlocks your credits."
                label="PIN"
                rise={rise}
                t={t}
                top={1090}
                value={
                  <>
                    {r.pin.slice(0, 3)}
                    <span aria-hidden style={{ marginLeft: 28 }} />
                    {r.pin.slice(3)}
                  </>
                }
              />
            </>
          )}

          {/* The 30-day rule and the app nudge, with the website's QR */}
          <motion.section
            aria-label="Keep your credits"
            className="absolute flex items-center rounded-[32px] bg-ec-step"
            style={{
              left: 60,
              width: 960,
              top: 1352,
              height: 232,
              padding: "0 32px",
              gap: 30,
            }}
            transition={t(0.2)}
            variants={rise}
          >
            <div className="flex-1">
              <p
                className="m-0 font-label text-ec-label"
                style={{ fontSize: 30, fontWeight: 600 }}
              >
                Don&apos;t lose your credits
              </p>
              <p
                className="m-0 font-sans text-ec-ink"
                style={{ fontSize: 26, lineHeight: 1.4, marginTop: 8 }}
              >
                Unused for {r?.expiry_days ?? 30} days, a guest account closes
                and its credits are lost. Create an account in the EcoCharge app
                and save this one into it to keep them.
              </p>
            </div>
            <figure
              className="m-0 flex shrink-0 flex-col items-center"
              style={{ gap: 6 }}
            >
              <div
                className="flex items-center justify-center rounded-2xl bg-ec-panel text-ec-text"
                style={{ width: 160, height: 160 }}
              >
                {site ? (
                  <QRCode
                    bgColor="transparent"
                    fgColor="currentColor"
                    size={134}
                    title="The EcoCharge website"
                    value={site}
                  />
                ) : (
                  <div
                    className="skeleton-pulse rounded-xl bg-ec-step"
                    style={{ width: 134, height: 134 }}
                  />
                )}
              </div>
              <figcaption
                className="font-sans text-ec-muted"
                style={{ fontSize: 20 }}
              >
                Get the app
              </figcaption>
            </figure>
          </motion.section>

          <motion.button
            className="absolute flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
            style={{
              left: 140,
              width: 800,
              top: 1620,
              height: 112,
              gap: 16,
              fontSize: 38,
              fontWeight: 500,
            }}
            transition={t(0.2)}
            type="button"
            variants={rise}
            onClick={() => router.push("/session")}
          >
            I&apos;ve saved it — continue
            <IconArrowRight aria-hidden size={42} stroke={2.2} />
          </motion.button>

          {/* The privacy promise, loud enough to notice (design review):
              it turns warn-coloured for the last 20 seconds. */}
          <motion.p
            className="absolute m-0 flex items-center justify-center font-sans text-ec-ink"
            style={{ left: 0, width: 1080, top: 1764, gap: 16, fontSize: 28 }}
            transition={t(0.2)}
            variants={rise}
          >
            <svg aria-hidden height={48} viewBox="0 0 48 48" width={48}>
              <circle
                className="stroke-ec-step-ring"
                cx={24}
                cy={24}
                fill="none"
                r={19}
                strokeWidth={6}
              />
              <circle
                className={`${left <= 20 ? "stroke-ec-warn" : "stroke-ec-cta"} transition-[stroke-dashoffset] duration-300 ease-linear`}
                cx={24}
                cy={24}
                fill="none"
                r={19}
                strokeDasharray={119.4}
                strokeDashoffset={119.4 * (1 - left / CLEAR_AFTER_S)}
                strokeLinecap="round"
                strokeWidth={6}
                transform="rotate(-90 24 24)"
              />
            </svg>
            <span>
              For your safety, this screen clears in{" "}
              <span
                className={`font-label tabular-nums ${left <= 20 ? "text-ec-warn-ink" : "text-ec-heading"}`}
                style={{ fontSize: 32, fontWeight: 600 }}
              >
                {clock}
              </span>
            </span>
          </motion.p>
        </main>
      </motion.div>
    </KioskStage>
  );
}

function ValueBlock({
  label,
  caption,
  value,
  top,
  t,
  rise,
}: {
  label: string;
  caption: string;
  value: React.ReactNode;
  top: number;
  t: (d: number) => { duration: number };
  rise: Variants;
}) {
  return (
    <motion.section
      aria-label={label}
      className="absolute flex items-center justify-between rounded-[32px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
      style={{ left: 60, width: 960, top, height: 220, padding: "0 44px" }}
      transition={t(0.2)}
      variants={rise}
    >
      <div className="min-w-0" style={{ width: 300 }}>
        <p
          className="m-0 font-label text-ec-label"
          style={{ fontSize: 34, fontWeight: 600 }}
        >
          {label}
        </p>
        <p
          className="m-0 font-sans text-ec-muted"
          style={{ fontSize: 24, lineHeight: 1.35, marginTop: 8 }}
        >
          {caption}
        </p>
      </div>
      <p
        className="m-0 shrink-0 whitespace-nowrap font-mono text-ec-heading tabular-nums"
        style={{
          fontSize: 104,
          fontWeight: 600,
          letterSpacing: "0.06em",
          lineHeight: 1,
        }}
      >
        {value}
      </p>
    </motion.section>
  );
}
