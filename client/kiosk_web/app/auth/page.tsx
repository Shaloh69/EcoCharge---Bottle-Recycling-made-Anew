"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import QRCode from "react-qr-code";
import {
  IconAlertTriangle,
  IconChevronLeft,
  IconChevronRight,
  IconDialpad,
  IconRefresh,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import {
  currentGuest,
  kioskApi,
  session,
  token,
  userStore,
  type GuestUser,
  type Tariff,
} from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";

const KIOSK_ID = process.env.NEXT_PUBLIC_KIOSK_ID ?? "1";
const API = process.env.NEXT_PUBLIC_API_URL ?? "";

/**
 * Kiosk /auth - scan with the app to start a visit. Redone 2026-09-20 in the
 * start image's language (brief 16 §5): references are deck page 26 ("Scan QR
 * to register", Back top-right) and deck page 25 (the mascot greeting the
 * person above the choice); the old start page's "what a bottle earns"
 * explainer moves here, as brief §2.7 decided.
 *
 * Behaviour carried over unchanged from the previous page, each piece of which
 * was a bug once:
 *  - the pairing code is minted by the SERVER (128 CSPRNG bits), fetched in an
 *    effect (a render-time code was a hydration mismatch);
 *  - the countdown runs down the server's own `expires_in`, and at zero a
 *    FRESH code is minted (it used to loop "2:00" over an expired code);
 *  - the QR is an https URL, so a phone without the app lands on the
 *    website's download page (guest mode is gone, 2026-09-18);
 *  - the "No app yet?" QR is the website's MAIN PAGE (user, 2026-10-01), read
 *    from /api/app-config, not from this build: never the APK or /download.
 *
 * 2026-10-03 (prompt 19): "Continue as Guest" for a person with no phone or a
 * dead one. Template: shadcn/ui login-03 (MIT) - the primary path, an "Or
 * continue with" divider ruled on both sides, and a full-width outlined
 * secondary button under it. The QR stays the primary path; the scan steps
 * moved into the text column (a vertical list) to make the room. Each guest
 * gets their OWN temporary account on /guest - this is not a shared guest.
 *
 * `?save=1` is the same page for a signed-in GUEST saving their credits to
 * the app (D3, KIOSK-EVENTS H8): the code is minted with the guest's token so
 * it carries the offer, the guest path is hidden, and Back returns to the
 * visit. KioskRoot leaves this one visit alive on /auth for that reason.
 *
 * Events on this page (docs/design-reference/KIOSK-EVENTS.md): F1 - the pairing
 * call fails -> the code card turns into a retry state with its own countdown;
 * F7 - the code expires -> a fresh one; F5 - 120 s untouched -> /start (K2).
 */

const CREST = 830; // where this page's sheet tops out at x = 540
/**
 * Mascot boxes from `python brand/tools/place_mascot.py` at crest 830: the
 * smallest `top` at which the waist cut reaches below this page's sheet band.
 * A scaled cut-out no longer follows a raised sheet's curve, and at first both
 * cut edges showed above it. Buer: hand 31 px clear. The suit's fingertips
 * touch the sheet line even in the source, so he can only stand at the far
 * left (clearance -0.5 px there): the easter egg mirrors the page, as the
 * easter-egg start image does.
 */
const LAYOUT = {
  buer: { scale: 0.6, left: 434, top: 335, textSide: "left" },
  easterEgg: { scale: 0.6, left: 20, top: 269, textSide: "right" },
} as const;

export default function AuthPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();

  const [timeLeft, setTimeLeft] = useState(120);
  const [lifetime, setLifetime] = useState(120);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [qrValue, setQrValue] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [pairError, setPairError] = useState(false);
  const [mintKey, setMintKey] = useState(0);
  const [tariff, setTariff] = useState<Tariff | null>(null);
  // Set only in "save to my app" mode, for a signed-in guest.
  const [saving, setSaving] = useState<GuestUser | null>(null);

  // Mint a pairing code (server-side), and again whenever mintKey moves.
  useEffect(() => {
    let cancelled = false;

    // Read here, not from state: the very first mint must already carry the
    // guest, and this effect runs before any state set on mount lands.
    const saveGuest =
      new URLSearchParams(window.location.search).get("save") === "1"
        ? currentGuest()
        : null;

    setSaving(saveGuest);

    void (async () => {
      try {
        const data = await kioskApi.startPairing(parseInt(KIOSK_ID), {
          saveGuest: saveGuest !== null,
        });

        if (cancelled) return;
        setSessionToken(data.session_token);
        // Swap a second or two early: a phone that scans in the last instant
        // then fails loudly on the old code instead of pairing one this screen
        // has stopped listening for. An older API sends no expires_in.
        const life = Math.max(10, (data.expires_in ?? 122) - 2);

        setLifetime(life);
        setTimeLeft(life);
        // No link from the server (neither WEBSITE_URL nor APP_DOWNLOAD_URL
        // set): fall back to the JSON older app builds understand - never the
        // bare code, which carries no kiosk id.
        setQrValue(
          data.qr_url ||
            JSON.stringify({
              sessionToken: data.session_token,
              kioskId: KIOSK_ID,
            }),
        );
        setPairError(false);
      } catch {
        if (!cancelled) {
          setPairError(true);
          setSessionToken(null);
          setQrValue(null);
          // Try again on a short countdown rather than never (F1).
          setLifetime(15);
          setTimeLeft(15);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mintKey]);

  // The download link and the tariff: nice to have, never blocking.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(`${API}/api/app-config`);

        if (!res.ok) return;
        const cfg = await res.json();

        // The website's main page, not the download (user, 2026-10-01). An
        // older API has no website_url: fall back to the download link's
        // site root, never the download itself.
        const site: string =
          cfg.website_url ||
          (cfg.download_url ?? "").replace(/\/download\/?$/, "");

        if (!cancelled && site) setDownloadUrl(site);
      } catch {
        /* a missing download link is not worth blocking pairing */
      }
    })();
    void (async () => {
      try {
        const t = await kioskApi.tariff();

        if (!cancelled) setTariff(t);
      } catch {
        /* the page explains the deal in words without the numbers */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Poll for the phone's scan (only once a code exists).
  useEffect(() => {
    if (!sessionToken) return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(
          `${API}/api/kiosk/qr-status?token=${sessionToken}`,
          {
            headers: token.get()
              ? { Authorization: `Bearer ${token.get()}` }
              : {},
          },
        );

        if (res.ok) {
          const data = await res.json();

          if (data.linked) {
            // A guest saving to the app (D3): /auth/linked offers the move.
            // The new person's token replaces the guest's - /qr-link already
            // ended the guest's session on the server.
            if (data.guest_offer) {
              sessionStorage.setItem(
                "guestOffer",
                JSON.stringify(data.guest_offer),
              );
            }
            token.set(data.access_token);
            session.set(String(data.session_id));
            userStore.set(data.user);
            clearInterval(poll);
            router.push("/auth/linked");
          }
        }
      } catch {
        /* polling - the next tick tries again */
      }
    }, 2000);

    return () => clearInterval(poll);
  }, [sessionToken, router]);

  // Countdown; at zero, a fresh code.
  useEffect(() => {
    const timer = setInterval(
      () => setTimeLeft((t) => Math.max(0, t - 1)),
      1000,
    );

    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (timeLeft === 0) setMintKey((k) => k + 1);
  }, [timeLeft]);

  // More than three tiers: tighter chips, so an admin edit cannot break the card.
  const dense = (tariff?.tiers.length ?? 0) > 3;
  const clock = `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, "0")}`;
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };

  const m = mascot ?? "buer";
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const lay = LAYOUT[m];
  const mw = box.w * lay.scale;
  const mh = box.h * lay.scale;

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
              style={{ left: lay.left, top: lay.top, width: mw, height: mh }}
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
                      ? "Buer, the EcoCharge mascot, holding a bottle"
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

        {/* Header: logo left, Back right (deck page 26) */}
        <motion.img
          alt="EcoCharge"
          className="absolute select-none"
          draggable={false}
          src="/brand/ecocharge-logo.svg"
          style={{ left: 60, top: 44, width: 300, height: 88 }}
          transition={t(0.18)}
          variants={rise}
        />
        <motion.button
          className="absolute flex items-center rounded-full border-2 border-ec-line bg-ec-panel font-label text-ec-ink outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97]"
          style={{
            right: 60,
            top: 54,
            height: 72,
            paddingLeft: 18,
            paddingRight: 30,
            gap: 6,
            fontSize: 28,
            fontWeight: 500,
          }}
          transition={t(0.18)}
          type="button"
          variants={rise}
          onClick={() => router.push(saving ? "/session" : "/start")}
        >
          <IconChevronLeft aria-hidden size={34} stroke={2.2} />
          Back
        </motion.button>

        <main>
          {/* Title block, on the ground beside the mascot */}
          <motion.h1
            className={`absolute m-0 font-welcome text-ec-heading ${lay.textSide === "right" ? "text-right" : ""}`}
            style={{
              ...(lay.textSide === "right" ? { right: 72 } : { left: 72 }),
              top: 196,
              fontSize: 124,
              fontWeight: 800,
              lineHeight: 0.95,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            {saving ? (
              <>
                Save to <br />
                your app
              </>
            ) : (
              <>
                Scan <br />
                to start
              </>
            )}
          </motion.h1>
          <motion.p
            className={`absolute m-0 font-sans text-ec-ink ${lay.textSide === "right" ? "text-right" : ""}`}
            style={{
              ...(lay.textSide === "right" ? { right: 76 } : { left: 76 }),
              top: 452,
              width: 400,
              fontSize: 32,
              lineHeight: "42px",
            }}
            transition={t(0.18)}
            variants={rise}
          >
            {saving
              ? `Scan with your EcoCharge app to move guest ${saving.guest_number}'s credits into it.`
              : "Link your EcoCharge app, and every bottle you recycle goes to your own account."}
          </motion.p>

          {/* The app's three steps, as a list in the text column */}
          <motion.ol
            aria-label="How to scan"
            className={`absolute m-0 flex list-none flex-col p-0 ${lay.textSide === "right" ? "items-end" : ""}`}
            style={{
              // Mirrored, the list stops short of the leaf sprig at x 880+
              // (it ran "code" into the leaves); his arm ends near x 530.
              ...(lay.textSide === "right" ? { right: 200 } : { left: 76 }),
              top: 640,
              gap: 14,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            {["Open EcoCharge", "Tap Scan Kiosk", "Point it at this code"].map(
              (label, i) => (
                <li
                  key={label}
                  className={`flex items-center ${lay.textSide === "right" ? "flex-row-reverse" : ""}`}
                  style={{ gap: 16 }}
                >
                  <span
                    className="flex shrink-0 items-center justify-center rounded-full bg-ec-badge font-label text-ec-on-cta"
                    style={{
                      width: 48,
                      height: 48,
                      fontSize: 26,
                      fontWeight: 600,
                    }}
                  >
                    {i + 1}
                  </span>
                  <span
                    className="whitespace-nowrap font-label text-ec-label"
                    style={{ fontSize: 28, fontWeight: 600 }}
                  >
                    {label}
                  </span>
                </li>
              ),
            )}
          </motion.ol>

          {/* The code: framed by the same scan brackets as the Scan step */}
          <motion.section
            aria-label="Pairing code"
            className="absolute"
            style={{ left: 310, top: 870, width: 460, height: 460 }}
            transition={t(0.2)}
            variants={{
              hidden: { opacity: 0, scale: 0.96 },
              shown: { opacity: 1, scale: 1 },
            }}
          >
            <svg
              aria-hidden
              className="pointer-events-none absolute"
              fill="none"
              strokeLinecap="round"
              strokeWidth={7}
              style={{ inset: -22 }}
              viewBox="0 0 504 504"
            >
              {[
                "M4 56V4h52",
                "M448 4h52v52",
                "M500 448v52h-52",
                "M56 500H4v-52",
              ].map((d) => (
                <path key={d} className="stroke-ec-scan-frame" d={d} />
              ))}
            </svg>
            <div className="absolute inset-0 flex items-center justify-center rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring">
              {qrValue ? (
                <div className="text-ec-text">
                  <QRCode
                    bgColor="transparent"
                    fgColor="currentColor"
                    size={384}
                    title="Scan with the EcoCharge app"
                    value={qrValue}
                  />
                </div>
              ) : pairError ? (
                <div
                  className="flex flex-col items-center px-10 text-center"
                  role="alert"
                  style={{ gap: 18 }}
                >
                  <IconAlertTriangle
                    aria-hidden
                    className="text-ec-warn"
                    size={72}
                    stroke={2.2}
                  />
                  <p
                    className="m-0 font-label text-ec-text"
                    style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.2 }}
                  >
                    I can&apos;t reach the EcoCharge server right now.
                  </p>
                  <p
                    className="m-0 font-sans text-ec-muted"
                    style={{ fontSize: 26 }}
                  >
                    Trying again in {clock}
                  </p>
                  <button
                    className="flex items-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
                    style={{
                      height: 76,
                      padding: "0 34px",
                      gap: 12,
                      fontSize: 28,
                      fontWeight: 500,
                    }}
                    type="button"
                    onClick={() => setMintKey((k) => k + 1)}
                  >
                    <IconRefresh aria-hidden size={30} stroke={2.2} />
                    Try again now
                  </button>
                </div>
              ) : (
                <div
                  aria-label="Preparing your code"
                  className="skeleton-pulse rounded-3xl bg-ec-step"
                  role="status"
                  style={{ width: 384, height: 384 }}
                />
              )}
            </div>
          </motion.section>

          {/* Countdown to a fresh code */}
          {!pairError && (
            <motion.div
              className="absolute flex items-center justify-center font-sans text-ec-muted"
              style={{ left: 0, width: 1080, top: 1352, gap: 14, fontSize: 28 }}
              transition={t(0.18)}
              variants={rise}
            >
              <svg aria-hidden height={40} viewBox="0 0 40 40" width={40}>
                <circle
                  className="stroke-ec-step"
                  cx={20}
                  cy={20}
                  fill="none"
                  r={16}
                  strokeWidth={5}
                />
                <circle
                  className="stroke-ec-cta transition-[stroke-dashoffset] duration-1000 ease-linear"
                  cx={20}
                  cy={20}
                  fill="none"
                  r={16}
                  strokeDasharray={100.5}
                  strokeDashoffset={100.5 * (1 - timeLeft / lifetime)}
                  strokeLinecap="round"
                  strokeWidth={5}
                  transform="rotate(-90 20 20)"
                />
              </svg>
              <span>
                New code in{" "}
                <span
                  className="font-label text-ec-heading tabular-nums"
                  style={{ fontWeight: 600 }}
                >
                  {clock}
                </span>
              </span>
            </motion.div>
          )}

          {/* The other way in (shadcn login-03's divider and secondary
              button): ruled on both sides, then one big outlined button -
              second to the QR, but never a small link. */}
          {/* Even 36 px gaps: countdown, divider, button, cards (design
              review 2026-10-03). The cards cannot grow into it: the server
              always sends exactly six tiers (creditService CREDIT_TIER_COUNT). */}
          {saving && (
            <motion.p
              className="absolute m-0 text-center font-sans text-ec-ink"
              style={{
                left: 120,
                width: 840,
                top: 1440,
                fontSize: 28,
                lineHeight: 1.4,
              }}
              transition={t(0.18)}
              variants={rise}
            >
              Nothing moves until you say yes on the next screen. Until then
              your credits stay on guest {saving.guest_number}.
            </motion.p>
          )}
          {!saving && (
            <>
              <motion.div
                className="absolute flex items-center font-sans text-ec-muted"
                style={{
                  left: 100,
                  width: 880,
                  top: 1430,
                  gap: 24,
                  fontSize: 26,
                }}
                transition={t(0.18)}
                variants={rise}
              >
                <span aria-hidden className="h-[2px] flex-1 bg-ec-line" />
                No phone with you?
                <span aria-hidden className="h-[2px] flex-1 bg-ec-line" />
              </motion.div>
              <motion.button
                className="absolute flex items-center rounded-full border-[3px] border-ec-cta bg-ec-panel font-label text-ec-heading outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.98] active:bg-ec-step"
                style={{
                  left: 100,
                  width: 880,
                  top: 1505,
                  height: 112,
                  padding: "0 36px 0 20px",
                  gap: 22,
                }}
                transition={t(0.18)}
                type="button"
                variants={rise}
                onClick={() => router.push("/guest")}
              >
                <span
                  aria-hidden
                  className="flex shrink-0 items-center justify-center rounded-full bg-ec-step text-ec-icon-charge"
                  style={{ width: 82, height: 82 }}
                >
                  <IconDialpad size={46} stroke={2.2} />
                </span>
                <span className="flex flex-1 flex-col items-start text-left">
                  <span
                    style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.05 }}
                  >
                    Continue as Guest
                  </span>
                  <span
                    className="font-sans text-ec-muted"
                    style={{ fontSize: 24, fontWeight: 400, marginTop: 2 }}
                  >
                    Your own guest number and PIN — no app needed
                  </span>
                </span>
                <IconChevronRight aria-hidden size={40} stroke={2.4} />
              </motion.button>
            </>
          )}

          {/* What a bottle earns (larger) and No app yet (smaller): B6, not twin cards */}
          <motion.section
            aria-label="What a bottle earns"
            className="absolute rounded-[32px] bg-ec-step"
            style={{
              // Anchored at the bottom and allowed to grow upward: the tiers are
              // admin-editable at runtime, and a fixed height let a fourth tier
              // push the footnote off the card (design review, 2026-09-20).
              left: 60,
              bottom: 50,
              width: 596,
              minHeight: 210,
              padding: "18px 28px",
            }}
            transition={t(0.18)}
            variants={rise}
          >
            {/* The rate rides on the heading line: with Table 2.3's six rows a
                separate footnote pushed the card up over the step labels. */}
            <div
              className="flex items-baseline justify-between"
              style={{ gap: 12 }}
            >
              <p
                className="m-0 font-label text-ec-label"
                style={{ fontSize: 26, fontWeight: 600 }}
              >
                What a bottle earns
              </p>
              <p
                className="m-0 whitespace-nowrap font-sans text-ec-ink"
                style={{ fontSize: dense ? 18 : 22 }}
              >
                {tariff
                  ? `1 credit = ${tariff.minutes_per_credit} ${tariff.minutes_per_credit === 1 ? "minute" : "minutes"} of charging`
                  : "Bigger bottles earn more time."}
              </p>
            </div>
            {/* Thesis Table 2.3 has six rows, two per category: a 3-column
                grid puts Small / Medium / Large in columns, the way the table
                reads, instead of six chips in one row too narrow to read. */}
            <div
              className="grid"
              style={{
                gap: dense ? 8 : 12,
                marginTop: dense ? 8 : 10,
                gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, tariff?.tiers.length ?? 3))}, minmax(0, 1fr))`,
                gridAutoFlow:
                  (tariff?.tiers.length ?? 0) === 6 ? "column" : "row",
                gridTemplateRows:
                  (tariff?.tiers.length ?? 0) === 6
                    ? "repeat(2, auto)"
                    : undefined,
              }}
            >
              {(tariff?.tiers ?? []).map((tier, i) => (
                <div
                  key={`${tier.label}-${tier.min_ml ?? i}`}
                  className="flex flex-1 flex-col items-center rounded-2xl bg-ec-panel"
                  style={{ padding: dense ? "6px 6px" : "10px 6px" }}
                >
                  <span
                    className="whitespace-nowrap font-label text-ec-heading tabular-nums"
                    style={{
                      fontSize: dense ? 24 : 30,
                      fontWeight: 600,
                      lineHeight: 1.1,
                    }}
                  >
                    {tier.credits} {tier.credits === 1 ? "credit" : "credits"}
                  </span>
                  <span
                    className="whitespace-nowrap font-sans text-ec-muted"
                    style={{ fontSize: dense ? 15 : 18, marginTop: 2 }}
                  >
                    {tier.size_label ??
                      (tier.max_ml
                        ? `up to ${tier.max_ml} ml`
                        : "anything bigger")}
                  </span>
                </div>
              ))}
            </div>
          </motion.section>

          <motion.section
            aria-label="No app yet"
            className="absolute flex items-center rounded-[32px] border-2 border-ec-line bg-ec-panel"
            style={{
              left: 676,
              bottom: 50,
              width: 344,
              height: 210,
              padding: "0 20px",
              gap: 16,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <div
              className="shrink-0 text-ec-text"
              style={{ width: 132, height: 132 }}
            >
              {downloadUrl ? (
                <QRCode
                  bgColor="transparent"
                  fgColor="currentColor"
                  size={132}
                  title="The EcoCharge website"
                  value={downloadUrl}
                />
              ) : (
                <div className="skeleton-pulse h-full w-full rounded-xl bg-ec-step" />
              )}
            </div>
            <div>
              <p
                className="m-0 font-label text-ec-text"
                style={{ fontSize: 26, fontWeight: 600 }}
              >
                No app yet?
              </p>
              <p
                className="m-0 font-sans text-ec-muted"
                style={{ fontSize: 20, lineHeight: 1.35, marginTop: 6 }}
              >
                Scan for our website and the app, then scan the big code.
              </p>
            </div>
          </motion.section>
        </main>
      </motion.div>
    </KioskStage>
  );
}
