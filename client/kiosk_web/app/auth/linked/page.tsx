"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { IconArrowsTransferDown, IconCheck } from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { guestApi, leaveToStart, userStore } from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { playLine } from "@/lib/speech";

/**
 * Kiosk /auth/linked - the phone just linked; greet the person, then go on
 * to /session by itself. Redone 2026-09-20 (brief 16 §5). References: deck
 * page 17/29/37 (the personal card: the person's name, big, on a curved
 * header) and page 18 (the success halo badge).
 *
 * Three things fixed in the redo:
 *  - The user was read from sessionStorage DURING RENDER, so the server
 *    rendered "Guest" and the browser the real name - a hydration mismatch
 *    on every link. Read in an effect now.
 *  - "Back" went to /auth and relied on KioskRoot's route guard to end the
 *    visit. "Not you?" ends it explicitly (K2: leaveToStart).
 *  - Only the first name and the balance are shown: this is a public screen,
 *    and /qr-status also carries the email, which never appears here.
 *
 * 2026-10-03 (prompt 19, D3; KIOSK-EVENTS H8): when a signed-in GUEST paired
 * this app to save their credits, the screen asks first - Flowbite's pop-up
 * modal (MIT): an icon, one question, confirm and cancel side by side. The
 * move happens only on "Yes"; left alone for 20 s it moves nothing (consent is
 * not a timeout) and the visit carries on, and the person can still save the
 * guest account later from the app with its number and PIN.
 *
 * Events (docs/design-reference/KIOSK-EVENTS.md): F2 - a 401 on the way ends
 * the visit (KioskRoot); a visit screen without a token goes home (K2 guard).
 */

const CREST = 900;
const AUTO_MS = 5000;
/** From `python brand/tools/place_mascot.py --crest 900 --scale 0.58`. */
const LAYOUT = {
  buer: { left: 237, top: 393, logo: { left: 60, top: 44 } },
  // The suit's fingertips touch the sheet line even in the source, so he can
  // only stand at the far left; like his start image, the logo goes right.
  easterEgg: { left: 20, top: 361, logo: { left: 720, top: 44 } },
} as const;
const SCALE = 0.58;

type LinkedUser = { name?: string; credit_balance?: number };
type Offer = { guest_number: string; credits: number };
type OfferPhase = "ask" | "moving" | "moved" | "gone" | "failed" | "declined";
const OFFER_S = 20;

export default function LinkedPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const [user, setUser] = useState<LinkedUser | null>(null);
  const [left, setLeft] = useState(AUTO_MS / 1000);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [phase, setPhase] = useState<OfferPhase | null>(null);
  const [offerLeft, setOfferLeft] = useState(OFFER_S);

  useEffect(() => {
    setUser(userStore.get());
    try {
      const o = JSON.parse(
        sessionStorage.getItem("guestOffer") ?? "null",
      ) as Offer | null;

      if (o?.guest_number) {
        setOffer(o);
        setPhase("ask");
      }
    } catch {
      /* no offer */
    }
    // Asked once: a reload must not ask again for an offer already answered.
    sessionStorage.removeItem("guestOffer");
  }, []);

  const asking = phase === "ask" || phase === "moving";

  const moveCredits = async () => {
    setPhase("moving");
    try {
      const r = await guestApi.claimOffer();
      const u = { ...(userStore.get() ?? {}), credit_balance: r.new_balance };

      userStore.set(u);
      setUser(u);
      setPhase("moved");
    } catch (err) {
      // 404 no_offer / 409 already_saved: the server answered, nothing moved.
      setPhase(
        err instanceof Error &&
          /no_offer|already_saved|nothing to save/i.test(err.message)
          ? "gone"
          : "failed",
      );
    }
  };

  // The offer's own countdown: unanswered, it moves nothing.
  useEffect(() => {
    if (phase !== "ask") return;
    const started = Date.now();
    const id = setInterval(() => {
      const l = Math.max(
        0,
        OFFER_S - Math.floor((Date.now() - started) / 1000),
      );

      setOfferLeft(l);
      if (l === 0) {
        clearInterval(id);
        setPhase("declined");
      }
    }, 250);

    return () => clearInterval(id);
  }, [phase]);

  // The visit has just started: greet once, in this screen's own voice.
  useEffect(() => {
    if (!mascot) return;
    playLine("welcome", mascot === "easterEgg" ? "easterEgg" : "buer");
  }, [mascot]);

  useEffect(() => {
    // Paused while the guest offer waits for an answer.
    if (asking) return;
    const started = Date.now();
    const tick = setInterval(() => {
      const remain = Math.max(0, AUTO_MS - (Date.now() - started));

      setLeft(Math.ceil(remain / 1000));
      if (remain === 0) {
        clearInterval(tick);
        router.push("/session");
      }
    }, 200);

    return () => clearInterval(tick);
  }, [router, asking]);

  const first = (user?.name ?? "").trim().split(/\s+/)[0] || "there";
  const balance = user?.credit_balance;
  const initial = first === "there" ? "" : first[0].toUpperCase();
  const m = mascot ?? "buer";
  const lay = LAYOUT[m];
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };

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
                left: lay.left,
                top: lay.top,
                width: box.w * SCALE,
                height: box.h * SCALE,
              }}
              transition={t(0.2)}
              variants={{
                hidden: { opacity: 0, y: 40 },
                shown: { opacity: 1, y: 0 },
              }}
            >
              {mascot && (
                <img
                  alt={
                    mascot === "buer"
                      ? "Buer, the EcoCharge mascot, waving hello"
                      : "The EcoCharge mascot, a man in a suit, holding out his hand"
                  }
                  className="mascot-bob block h-full w-full"
                  src={`/brand/${m === "buer" ? "mascot-default.webp" : "mascot-easter-egg.webp"}`}
                />
              )}
            </motion.div>
          }
          crest={CREST}
        />

        <motion.img
          alt="EcoCharge"
          className="pointer-events-none absolute select-none"
          src="/brand/ecocharge-logo.svg"
          style={{ ...lay.logo, width: 300, height: 88 }}
          transition={t(0.18)}
          variants={rise}
        />

        {/* The success badge sits on the sheet's crest (deck page 18's halo) */}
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

        <main className="pointer-events-none absolute inset-0">
          <motion.h1
            className="absolute inset-x-0 m-0 text-center font-welcome text-ec-heading"
            style={{
              top: 1116,
              fontSize: first.length > 10 ? 100 : 120,
              fontWeight: 800,
              lineHeight: 1,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            Welcome, {first}!
          </motion.h1>
          <motion.p
            className="absolute inset-x-0 m-0 text-center font-sans text-ec-ink"
            style={{ top: 1262, fontSize: 34 }}
            transition={t(0.18)}
            variants={rise}
          >
            {phase === "moved" && offer
              ? `Guest ${offer.guest_number}'s credits are in your account now.`
              : phase === "gone"
                ? "That guest account was already saved."
                : phase === "failed"
                  ? "The credits didn't move just now. Save the guest account from the app later."
                  : "Your app is linked. Every bottle counts for you now."}
          </motion.p>

          {!asking && (
            <>
              {/* The person's card (deck 17/29/37), without anything private */}
              <motion.section
                aria-label="Your account"
                className="absolute flex items-center rounded-[32px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
                style={{
                  left: 190,
                  top: 1348,
                  width: 700,
                  height: 150,
                  padding: "0 34px",
                  gap: 26,
                }}
                transition={t(0.18)}
                variants={rise}
              >
                <span
                  aria-hidden
                  className="flex shrink-0 items-center justify-center rounded-full bg-ec-badge font-label text-ec-on-cta"
                  style={{
                    width: 88,
                    height: 88,
                    fontSize: 44,
                    fontWeight: 600,
                  }}
                >
                  {initial}
                </span>
                <div className="min-w-0">
                  <p
                    className="m-0 truncate font-label text-ec-text"
                    style={{ fontSize: 38, fontWeight: 600 }}
                  >
                    {first === "there" ? "Your account" : first}
                  </p>
                  <p
                    className="m-0 font-sans text-ec-muted"
                    style={{ fontSize: 26 }}
                  >
                    {typeof balance === "number" ? (
                      <>
                        <span
                          className="font-label text-ec-heading tabular-nums"
                          style={{ fontWeight: 600 }}
                        >
                          {balance}
                        </span>{" "}
                        {balance === 1 ? "credit" : "credits"} ready to use
                      </>
                    ) : (
                      "Linked to this kiosk"
                    )}
                  </p>
                </div>
              </motion.section>
            </>
          )}
          {asking && offer ? (
            <motion.section
              aria-label="Save your guest credits"
              className="pointer-events-auto absolute flex flex-col items-center rounded-[36px] bg-ec-panel text-center shadow-[var(--shadow-soft)] inset-ring-4 inset-ring-ec-step-ring"
              role="dialog"
              style={{
                left: 100,
                // In the account card's place, which steps aside while asking.
                top: 1348,
                width: 880,
                padding: "30px 44px 28px",
              }}
              transition={t(0.2)}
              variants={{
                hidden: { opacity: 0, scale: 0.96 },
                shown: { opacity: 1, scale: 1 },
              }}
            >
              <span
                aria-hidden
                className="flex items-center justify-center rounded-full bg-ec-step text-ec-icon-charge"
                style={{ width: 76, height: 76 }}
              >
                <IconArrowsTransferDown size={44} stroke={2.2} />
              </span>
              <p
                className="m-0 font-label text-ec-text"
                style={{
                  fontSize: 40,
                  fontWeight: 600,
                  lineHeight: 1.25,
                  marginTop: 14,
                }}
              >
                Move{" "}
                <span className="text-ec-heading tabular-nums">
                  {offer.credits} {offer.credits === 1 ? "credit" : "credits"}
                </span>{" "}
                from guest{" "}
                <span className="font-mono">{offer.guest_number}</span> into{" "}
                {first === "there" ? "this account" : `${first}'s account`}?
              </p>
              <div className="flex" style={{ gap: 18, marginTop: 22 }}>
                <button
                  className="flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed disabled:opacity-70"
                  disabled={phase === "moving"}
                  style={{
                    width: 360,
                    height: 100,
                    fontSize: 32,
                    fontWeight: 500,
                  }}
                  type="button"
                  onClick={() => void moveCredits()}
                >
                  {phase === "moving" ? "Moving…" : "Yes, move them"}
                </button>
                <button
                  className="flex items-center justify-center rounded-full border-2 border-ec-line bg-ec-panel font-label text-ec-ink outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] disabled:opacity-70"
                  disabled={phase === "moving"}
                  style={{
                    width: 260,
                    height: 100,
                    fontSize: 32,
                    fontWeight: 500,
                  }}
                  type="button"
                  onClick={() => setPhase("declined")}
                >
                  Not now
                </button>
              </div>
              <p
                className="m-0 font-sans text-ec-ink"
                style={{ fontSize: 26, marginTop: 18, lineHeight: 1.35 }}
              >
                {phase === "moving" ? (
                  "One moment…"
                ) : (
                  <>
                    Nothing moves without a yes.{" "}
                    <span
                      className="font-label text-ec-heading tabular-nums"
                      style={{ fontWeight: 600 }}
                    >
                      {offerLeft} s
                    </span>{" "}
                    left to answer.
                  </>
                )}
              </p>
            </motion.section>
          ) : (
            <>
              {/* One action, and a visible countdown into the session */}
              <motion.button
                className="pointer-events-auto absolute flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
                style={{
                  left: 290,
                  top: 1570,
                  width: 500,
                  height: 100,
                  gap: 22,
                  fontSize: 36,
                  fontWeight: 500,
                }}
                transition={t(0.18)}
                type="button"
                variants={rise}
                onClick={() => router.push("/session")}
              >
                Let&apos;s go
                <span
                  aria-hidden
                  className="relative flex items-center justify-center"
                  style={{ width: 52, height: 52 }}
                >
                  <svg className="absolute inset-0" viewBox="0 0 52 52">
                    <circle
                      className="stroke-ec-on-cta/30"
                      cx={26}
                      cy={26}
                      fill="none"
                      r={22}
                      strokeWidth={5}
                    />
                    {/* Reduced motion: the CSS stops the sweep and this stepped
                    offset shows (see OutcomeScreen for why not in JS). */}
                    <circle
                      className="countdown-sweep stroke-ec-on-cta"
                      cx={26}
                      cy={26}
                      fill="none"
                      r={22}
                      strokeDasharray={138.2}
                      strokeDashoffset={138.2 * (1 - left / (AUTO_MS / 1000))}
                      strokeLinecap="round"
                      strokeWidth={5}
                      style={{ animationDuration: `${AUTO_MS}ms` }}
                      transform="rotate(-90 26 26)"
                    />
                  </svg>
                  <span
                    className="tabular-nums"
                    style={{ fontSize: 26, fontWeight: 600 }}
                  >
                    {left}
                  </span>
                </span>
              </motion.button>
              <p aria-live="polite" className="sr-only">
                Continuing in {left} seconds
              </p>

              <motion.button
                className="pointer-events-auto absolute rounded-full font-label text-ec-muted underline decoration-2 underline-offset-8 outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:text-ec-text"
                style={{
                  left: 390,
                  top: 1712,
                  width: 300,
                  height: 72,
                  fontSize: 30,
                  fontWeight: 500,
                }}
                transition={t(0.18)}
                type="button"
                variants={rise}
                onClick={() => void leaveToStart()}
              >
                Not you? Cancel
              </motion.button>
            </>
          )}
        </main>
      </motion.div>
    </KioskStage>
  );
}
