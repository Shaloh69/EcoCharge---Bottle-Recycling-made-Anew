"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconBattery,
  IconBoltFilled,
  IconChevronRight,
  IconHandFinger,
  IconRecycle,
} from "@tabler/icons-react";

import { KioskStage, STAGE_H, STAGE_W } from "@/components/kiosk/KioskStage";
import { useMascot, type Mascot } from "@/lib/mascot";
import { playLine } from "@/lib/speech";
import lockup from "@/lib/brand/logo-lockup.json";
import placement from "@/lib/brand/mascot-placement.json";

/**
 * Kiosk start page = the user's image, exactly
 * (docs/design-reference/brand/kiosk-start-default-mascot.png; brief 16 §2, R9).
 *
 * Built as a fixed 1080x1920 stage: every layer sits at the coordinates it was
 * measured at in the image, so a screenshot of this page overlays the image
 * pixel for pixel - that overlay is the acceptance test (±16 px per region).
 * Art comes from brand/ (traced or cut out, never cropped from the image);
 * the sheet is drawn natively on the image's own measured curve; the text is
 * live text in the measured fonts; the step strip is rebuilt WITHOUT the
 * pasted grey box the image carries (brief §2.3, user's answer to Q3).
 *
 * The 1-in-100 easter egg swaps in its own image's layout: logo right-aligned
 * and higher so it clears his hair (brief §2.2). The sheet is the same in both.
 *
 * "/" redirects here, and KioskRoot counts it as home. The technician's way
 * to /diag is a 3-second press on the logo - the image has no room for a
 * visible "System Check" button, and a stranger should not find one.
 */

type Layout = {
  mascot: { file: string; x: number; y: number; w: number; h: number };
  sheetEdgePoly: number[];
  logo: { x: number; y: number; w: number; h: number };
  tagline: { left?: number; right?: number; top: number; size: number };
  callout: { file: string; x: number; y: number; w: number; h: number };
};

const LAYOUTS: Record<Mascot, Layout> = {
  buer: {
    mascot: { ...placement.default, file: "mascot-default.webp" },
    sheetEdgePoly: placement.default.sheetEdgePoly,
    logo: lockup.kioskFrame.default,
    tagline: { left: 318, top: 208, size: 32 },
    callout: { file: "callout.svg", x: 700, y: 355, w: 345, h: 350 },
  },
  easterEgg: {
    mascot: { ...placement.easterEgg, file: "mascot-easter-egg.webp" },
    sheetEdgePoly: placement.easterEgg.sheetEdgePoly,
    logo: lockup.kioskFrame.easterEgg,
    tagline: { right: STAGE_W - 1052, top: 156, size: 32 },
    callout: { file: "callout-easter-egg.svg", x: 600, y: 240, w: 475, h: 490 },
  },
};

/** The sheet's top edge: the image's own curve, measured per column (brief §2.2). */
function sheetPath(poly: number[], offset = 0) {
  const y = (x: number) => poly.reduce((acc, c) => acc * x + c, 0) + offset;
  let d = `M0 ${y(0).toFixed(1)}`;

  for (let x = 12; x <= STAGE_W; x += 12) d += ` L${x} ${y(x).toFixed(1)}`;

  return `${d} L${STAGE_W} ${STAGE_H} L0 ${STAGE_H} Z`;
}

const STEPS = [
  { n: 1, label: "Scan", cx: 215, icon: "scan" },
  { n: 2, label: "Deposit", cx: 552, icon: "deposit" },
  { n: 3, label: "Charge", cx: 896, icon: "charge" },
] as const;
const STEP_CY = 1667;
/** Chevron centres, measured in the image - not the midpoints between circles. */
const CHEVRON_CX = [389.5, 716.5];
const STEP_D = 170;

const rise = {
  hidden: { opacity: 0, y: 18 },
  shown: { opacity: 1, y: 0 },
};

export default function StartPage() {
  const router = useRouter();
  const mascot = useMascot();
  // Brief B8: ALL motion off under reduced motion. framer-motion's "user" mode
  // (app/providers.tsx) still fades opacity, so the entrance is made instant.
  const reduce = useReducedMotion();
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toDiag = useRef(false);

  const proceed = () => {
    if (toDiag.current) return;
    // The first touch is the one line the machine says unprompted, and only
    // the suit mascot says it, in his Arabic-accented voice (user, 2026-09-22:
    // "Hi, hello, how are you?" happens only with the Arabic accent; Buer has
    // no such line and stays silent here).
    if (mascot === "easterEgg") playLine("hello", "easterEgg");
    router.push("/auth");
  };

  const logoDown = () => {
    toDiag.current = false;
    pressTimer.current = setTimeout(() => {
      toDiag.current = true;
      router.push("/diag");
    }, 3000);
  };
  const logoUp = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };

  const L = LAYOUTS[mascot ?? "buer"];

  return (
    <KioskStage className="bg-ec-ground">
      {/* A tap anywhere proceeds - it is an attract screen; the pill says how.
          Every layer that spans the stage but is not a control is
          pointer-events-none: the step strip once swallowed every tap on the
          CTA, and the sheet made the logo's 3-second technician press
          unreachable (both found by testing taps, not by the overlay). */}
      <motion.div
        animate={mascot ? "shown" : "hidden"}
        className="absolute inset-0 bg-ec-ground text-ec-ink"
        initial="hidden"
        role="presentation"
        transition={{ staggerChildren: reduce ? 0 : 0.028 }}
        onClick={proceed}
      >
        {/* Decoration: blob, hills, sprigs - traced from the image */}
        <img
          alt=""
          className="pointer-events-none absolute left-0 top-0"
          height={1400}
          src="/brand/start-background.svg"
          width={STAGE_W}
        />

        {/* The mascot. Her waist is cut in the source, so she enters from
            below the sheet and her ambient motion only ever goes DOWN: the cut
            edge never rises above the sheet (brief §3.2). */}
        <motion.div
          className="absolute"
          style={{
            left: L.mascot.x,
            top: L.mascot.y,
            width: L.mascot.w,
            height: L.mascot.h,
          }}
          transition={{ duration: reduce ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          variants={{
            hidden: { opacity: 0, y: 48 },
            shown: { opacity: 1, y: 0 },
          }}
        >
          {mascot && (
            <img
              alt={
                mascot === "buer"
                  ? "Buer, the EcoCharge mascot, holding a bottle"
                  : "The EcoCharge mascot, a man in a suit, holding out his hand"
              }
              className="mascot-bob block h-full w-full"
              src={`/brand/${L.mascot.file}`}
            />
          )}
        </motion.div>

        <motion.img
          alt=""
          className="pointer-events-none absolute"
          src={`/brand/${L.callout.file}`}
          style={{
            left: L.callout.x,
            top: L.callout.y,
            width: L.callout.w,
            height: L.callout.h,
          }}
          transition={{ duration: reduce ? 0 : 0.18 }}
          variants={{
            hidden: { opacity: 0, rotate: -4, scale: 0.94 },
            shown: { opacity: 1, rotate: 0, scale: 1 },
          }}
        />
        <span className="sr-only">Recycle bottles, big impact!</span>

        {/* Logo + tagline. The tagline is live text, not part of the SVG. */}
        <motion.div
          transition={{ duration: reduce ? 0 : 0.18 }}
          variants={{
            hidden: { opacity: 0, y: -12 },
            shown: { opacity: 1, y: 0 },
          }}
        >
          <img
            alt="EcoCharge"
            className="absolute select-none"
            draggable={false}
            src="/brand/ecocharge-logo.svg"
            style={{
              left: L.logo.x,
              top: L.logo.y,
              width: L.logo.w,
              height: L.logo.h,
            }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerCancel={logoUp}
            onPointerDown={logoDown}
            onPointerLeave={logoUp}
            onPointerUp={logoUp}
          />
          <p
            className="absolute m-0 whitespace-nowrap font-sans text-ec-ink"
            style={{
              left: L.tagline.left,
              right: L.tagline.right,
              top: L.tagline.top,
              fontSize: L.tagline.size,
              letterSpacing: "0.02em",
              lineHeight: 1.2,
            }}
          >
            Recycle.Charge. A Greener Tomorrow
          </p>
        </motion.div>

        {/* The sheet: a pale-green band, then the sheet itself, on the image's curve */}
        <svg
          aria-hidden
          className="pointer-events-none absolute left-0 top-0"
          height={STAGE_H}
          viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
          width={STAGE_W}
        >
          {/* The band starts 6 px above the measured curve: the mascot
              cut-outs stop 3-5.5 px above it (brand/tools/mascot_cutouts.py
              follows the image's raw edge where it dips below the fit), and
              drawn on the curve itself the band left a cream sliver under the
              waist - invisible under Buer's apron, a light line under the
              suit. The image's own band top is within 5 px of this. */}
          <path
            className="fill-ec-sheet-band"
            d={sheetPath(L.sheetEdgePoly, -6)}
          />
          <path className="fill-ec-sheet" d={sheetPath(L.sheetEdgePoly, 17)} />
        </svg>

        <main className="pointer-events-none absolute inset-0">
          <motion.h1
            className="absolute inset-x-0 m-0 text-center font-welcome text-ec-heading"
            style={{
              top: 1198,
              fontSize: 122,
              fontWeight: 800,
              lineHeight: 1,
              letterSpacing: "0.01em",
              paddingRight: 15,
            }}
            transition={{ duration: reduce ? 0 : 0.18 }}
            variants={rise}
          >
            Welcome!
          </motion.h1>

          <motion.p
            className="absolute m-0 text-center font-sans text-ec-ink"
            style={{
              left: 297,
              width: 480,
              top: 1333,
              fontSize: 33,
              lineHeight: "38px",
              letterSpacing: "0.015em",
            }}
            transition={{ duration: reduce ? 0 : 0.18 }}
            variants={rise}
          >
            Turn your empty bottles into charging credits.
          </motion.p>

          <motion.button
            className="pointer-events-auto absolute flex items-center rounded-full bg-ec-cta font-label text-ec-on-cta shadow-none outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
            style={{
              left: 317,
              top: 1447,
              width: 448,
              height: 88,
              paddingLeft: 20,
              gap: 36,
              fontSize: 32,
              fontWeight: 500,
            }}
            transition={{ duration: reduce ? 0 : 0.18 }}
            type="button"
            variants={rise}
            onClick={(e) => {
              e.stopPropagation();
              proceed();
            }}
          >
            <span
              aria-hidden
              className="cta-tap relative block"
              style={{ width: 76, height: 76 }}
            >
              <svg className="absolute inset-0" fill="none" viewBox="0 0 66 66">
                <path
                  className="stroke-ec-on-cta"
                  d="M40 51H14a9 9 0 0 1-9-9V14a9 9 0 0 1 9-9h28a9 9 0 0 1 9 9v17"
                  strokeLinecap="round"
                  strokeWidth={4.5}
                />
              </svg>
              <IconHandFinger
                className="absolute"
                size={58}
                stroke={2.2}
                style={{ left: 23, top: 18 }}
              />
            </span>
            Touch to Proceed
          </motion.button>

          {/* Scan › Deposit › Charge - rebuilt natively, NO box (Q3). It spans the
            stage so its children can use frame coordinates, so it must not
            take pointer events: it sat over the CTA and swallowed every tap. */}
          <motion.ol
            aria-label="How it works"
            className="pointer-events-none absolute inset-0 m-0 list-none p-0"
            transition={{ duration: reduce ? 0 : 0.18 }}
            variants={rise}
          >
            {STEPS.map((s, i) => (
              <li key={s.n}>
                <div
                  className="absolute rounded-full bg-ec-step inset-ring-5 inset-ring-ec-step-ring"
                  style={{
                    left: s.cx - STEP_D / 2,
                    top: STEP_CY - STEP_D / 2,
                    width: STEP_D,
                    height: STEP_D,
                  }}
                >
                  <StepIcon kind={s.icon} />
                </div>
                <span
                  className="absolute flex items-center justify-center rounded-full bg-ec-badge font-label text-ec-on-cta"
                  style={{
                    left: s.cx - 83 - 26,
                    top: 1614 - 26,
                    width: 52,
                    height: 52,
                    fontSize: 30,
                    fontWeight: 600,
                  }}
                >
                  {s.n}
                </span>
                <span
                  className="absolute text-center font-label text-ec-label"
                  style={{
                    left: s.cx - 100,
                    width: 200,
                    top: 1748,
                    fontSize: 34,
                    fontWeight: 600,
                    lineHeight: 1.2,
                  }}
                >
                  {s.label}
                </span>
                {i < STEPS.length - 1 && (
                  <IconChevronRight
                    aria-hidden
                    className="absolute text-ec-chevron"
                    size={60}
                    stroke={3}
                    style={{ left: CHEVRON_CX[i] - 30, top: 1640 }}
                  />
                )}
              </li>
            ))}
          </motion.ol>
        </main>

        {/* Footer: the rules sit where the image has them (107-196 and
            900-989); they are not symmetric about the text, so they are
            placed, not flexed. */}
        <motion.footer
          className="absolute inset-x-0 top-0 font-sans text-ec-ink"
          transition={{ duration: reduce ? 0 : 0.18 }}
          variants={rise}
        >
          <span
            aria-hidden
            className="absolute block h-[2px] bg-ec-rule"
            style={{ left: 107, width: 89, top: 1856 }}
          />
          <p
            className="absolute m-0 whitespace-nowrap text-center"
            style={{
              left: 138,
              width: 800,
              top: 1841,
              fontSize: 25.7,
              lineHeight: "32px",
            }}
          >
            Thank you for supporting a cleaner and greener campus!
          </p>
          <span
            aria-hidden
            className="absolute block h-[2px] bg-ec-rule"
            style={{ left: 900, width: 89, top: 1856 }}
          />
        </motion.footer>
      </motion.div>
    </KioskStage>
  );
}

function StepIcon({ kind }: { kind: "scan" | "deposit" | "charge" }) {
  if (kind === "scan") {
    // Scan: a slim PET bottle in a landscape frame of corner brackets, drawn
    // to the image (Tabler's bottle is a squat flask). The image leans the
    // bottle ~8 degrees; the brackets are a lighter green.
    return (
      <svg
        aria-hidden
        className="absolute inset-0"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        viewBox="0 0 170 170"
      >
        {[
          "M40 65V52h13",
          "M121 52h13v13",
          "M134 111v13h-13",
          "M53 124H40v-13",
        ].map((d) => (
          <path
            key={d}
            className="stroke-ec-scan-frame"
            d={d}
            strokeWidth={4.5}
          />
        ))}
        <g
          className="stroke-ec-icon-scan"
          strokeWidth={5}
          transform="rotate(8 86 86)"
        >
          <rect height={11} rx={3} width={16} x={78} y={32} />
          <path d="M80 43v6c0 6-10 9-10 17v60c0 6 3 13 8 13 3-3 6-3 8 0 2-3 5-3 8 0 5 0 8-7 8-13V66c0-8-10-11-10-17v-6" />
          <path d="M70 70h32M70 92h32" />
        </g>
      </svg>
    );
  }
  if (kind === "deposit") {
    // Deposit: a lidded bin with a white recycle mark, drawn to the image's
    // measured size. Tabler's filled archive has a handle slot cut into its
    // body, which jumbled the recycle mark laid over it.
    return (
      <>
        <svg aria-hidden className="absolute inset-0" viewBox="0 0 170 170">
          <rect
            className="fill-ec-icon-deposit"
            height={14}
            rx={4}
            width={105}
            x={33}
            y={41}
          />
          <rect
            className="fill-ec-icon-deposit"
            height={75}
            rx={7}
            width={95}
            x={38}
            y={58}
          />
        </svg>
        <IconRecycle
          className="absolute text-ec-on-cta"
          size={58}
          stroke={2.1}
          style={{ left: 56, top: 66 }}
        />
      </>
    );
  }

  // Charge: a horizontal battery with a bolt. Tabler's battery-charging
  // breaks the outline around its bolt and read as "{⚡}" at this size.
  return (
    <>
      <IconBattery
        className="absolute text-ec-icon-charge"
        size={150}
        stroke={1.05}
        style={{ left: 10, top: 10 }}
      />
      <IconBoltFilled
        className="absolute text-ec-icon-charge"
        size={40}
        style={{ left: 62, top: 65 }}
      />
    </>
  );
}
