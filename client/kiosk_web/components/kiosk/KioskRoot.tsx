"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";

import { IdleScreen } from "./IdleScreen";

import {
  HOME,
  currentGuest,
  endKioskSession,
  leaveToStart,
  token,
} from "@/lib/api";
import { pollDatasetState, useDatasetState } from "@/lib/dataset";
import { IdleSuspendProvider, useIdleSuspendState } from "@/lib/idle-suspend";
import { I18nProvider, useI18n } from "@/lib/i18n";

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1", 10);
/** How often the screen asks whether the admin has taken it out of service. */
const DATASET_POLL_MS = 3_000;
const HOME_IDLE_MS = 30_000;
// Inside a visit (user, 2026-11-11: "give it more time and a notification"):
// 3 minutes of nothing, then "Are you still there?" for 30 s, then the visit
// ends. Was a silent 2 minutes.
const AWAY_IDLE_MS = 180_000;
const STILL_THERE_SECONDS = 30;
/**
 * The longest a page may hold the idle timer off (scanning, waiting for the
 * bin). A real scan or bin wait is seconds; a page stuck in its suspended
 * state - a sensor that never answers - would otherwise hold the screen
 * forever, which is the dead end the user saw on 2026-09-19 (brief §11b K1).
 */
const MAX_SUSPEND_MS = 180_000;

/** Screens with nobody's visit on them. `/start` is home since 2026-09-19. */
const isHome = (p: string) => p === "/" || p === "/start";
/** Screens that make sense only inside a visit. */
const needsVisit = (p: string) =>
  p === "/session" ||
  p.startsWith("/session/") ||
  p === "/auth/linked" ||
  // The guest visit /guest just created (prompt 19, 2026-10-03).
  p === "/guest/new";
/** Screens a visit must never survive onto (a stray Back, a restored tab). */
const endsVisit = (p: string) => isHome(p) || p === "/auth" || p === "/guest";
/**
 * The one exception: a signed-in GUEST on /auth?save=1 pairing the app to
 * save their credits (prompt 19, D3). Their visit must survive /auth until the
 * phone links; the link then ends it on the server (/qr-link closes every
 * other session on this kiosk). Anyone else on /auth is ended as before.
 */
const savingGuest = (p: string) =>
  p === "/auth" &&
  new URLSearchParams(window.location.search).get("save") === "1" &&
  currentGuest() !== null;
const IDLE_EVENTS = [
  "touchstart",
  "click",
  "mousemove",
  "keydown",
  "scroll",
] as const;

export function KioskRoot({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <IdleSuspendProvider>
        <KioskRootInner>{children}</KioskRootInner>
      </IdleSuspendProvider>
    </I18nProvider>
  );
}

function KioskRootInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const suspended = useIdleSuspendState();
  const { reset: resetLanguage } = useI18n();
  const resetLanguageRef = useRef(resetLanguage);

  const [showIdle, setShowIdle] = useState(false);
  // "Are you still there?" countdown (seconds left), or null when not asked.
  const [askLeft, setAskLeft] = useState<number | null>(null);
  const askRef = useRef(false);
  const dataset = useDatasetState();

  // Dataset gathering (2026-10-12): while the admin has this kiosk out of
  // service, every screen gives way to /dataset - which records the camera -
  // and when the session is over, /dataset gives way to home. Nothing moves
  // until the FIRST answer has arrived, or a reload of /dataset would be sent
  // home before the server was asked.
  useEffect(() => {
    void pollDatasetState(KIOSK_ID);
    const id = setInterval(() => void pollDatasetState(KIOSK_ID), DATASET_POLL_MS);

    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!dataset.known) return;
    const out = dataset.active || dataset.closing;

    if (out && pathname !== "/dataset") {
      // Whoever was here is signed out first, so their token dies with it.
      void (async () => {
        if (token.get() !== null) await endKioskSession();
        window.location.replace("/dataset");
      })();
    } else if (!out && pathname === "/dataset") {
      window.location.replace(HOME);
    }
  }, [dataset.known, dataset.active, dataset.closing, pathname]);

  // Refs so timer callbacks always see current values without stale closures
  const isHomeRef = useRef(isHome(pathname));
  const idleRef = useRef(false); // mirrors showIdle — prevents event-handler re-registration
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suspendCapRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suspendedRef = useRef(suspended);

  useEffect(() => {
    isHomeRef.current = isHome(pathname);
  }, [pathname]);

  // Brief §11b K2: a visit exists only on the screens that belong to one.
  // Reaching a visit screen without a token (Back after the end) goes home;
  // reaching a home screen WITH one (Back from inside a visit, a restored
  // tab) ends that visit on the spot.
  useEffect(() => {
    const held = token.get() !== null;

    if (needsVisit(pathname) && !held) {
      window.location.replace(HOME);
    } else if (endsVisit(pathname) && held && !savingGuest(pathname)) {
      void endKioskSession();
    }
  }, [pathname]);

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  };

  // The idle timeout. At home it only shows the attract screen. Anywhere
  // else it ends the visit: the person has walked away, and the next person
  // must not inherit their session (brief §11b K2).
  const goIdle = useCallback(() => {
    // The dataset screen has nobody to walk away from, and sending it "home"
    // would only bounce it straight back.
    if (window.location.pathname === "/dataset") return;
    idleRef.current = true;
    // A shared public machine: the next person must not inherit the last
    // person's language. Back to English every time the kiosk goes idle.
    resetLanguageRef.current();
    if (isHomeRef.current) {
      setShowIdle(true);
    } else {
      void leaveToStart();
    }
  }, []);

  // Schedule the next idle trigger based on the current page. A no-op while
  // suspended (SCANNING, bin-confirmation) — the effect below re-arms this
  // once suspension actually clears, rather than letting a stale timer fire
  // mid-scan just because it happened to be longer than that particular
  // scan took.
  const startTimer = useCallback(() => {
    clearTimer();
    if (suspendedRef.current) return;
    const ms = isHomeRef.current ? HOME_IDLE_MS : AWAY_IDLE_MS;

    timerRef.current = setTimeout(() => {
      if (suspendedRef.current) return; // safety net if suspension raced the timeout
      // Inside a visit, ask first; at home the attract screen needs no warning.
      if (!isHomeRef.current && window.location.pathname !== "/dataset") {
        askRef.current = true;
        setAskLeft(STILL_THERE_SECONDS);

        return;
      }
      goIdle();
    }, ms);
  }, [goIdle]);

  // User activity → reset timer (skip while idle screen is visible).
  const resetIdle = useCallback(() => {
    // While asked, only the button counts: a stray touch must not hide the
    // question and leave the visit open for someone who has gone.
    if (idleRef.current || askRef.current) return;
    startTimer();
  }, [startTimer]);

  // Suspension changes → clear the timer immediately while suspended, and
  // re-arm it the moment suspension lifts (unless the idle screen is
  // already showing, in which case activity/dismiss handles it as usual).
  //
  // Suspension is capped: past MAX_SUSPEND_MS the page is treated as stuck
  // and the idle action runs anyway, so no page can hold a visit open forever.
  useEffect(() => {
    suspendedRef.current = suspended;
    if (suspendCapRef.current) clearTimeout(suspendCapRef.current);
    if (suspended) {
      clearTimer();
      suspendCapRef.current = setTimeout(() => {
        console.warn(
          `[kiosk] idle suspended for ${MAX_SUSPEND_MS / 1000}s — treating the page as stuck`,
        );
        goIdle();
      }, MAX_SUSPEND_MS);
    } else if (!idleRef.current) {
      startTimer();
    }
  }, [suspended, startTimer, goIdle]);

  // Wire up global activity listeners once on mount.
  useEffect(() => {
    IDLE_EVENTS.forEach((e) =>
      window.addEventListener(e, resetIdle, { passive: true }),
    );
    startTimer();

    return () => {
      IDLE_EVENTS.forEach((e) => window.removeEventListener(e, resetIdle));
      clearTimer();
      if (suspendCapRef.current) clearTimeout(suspendCapRef.current);
    };
  }, []);

  // Count the "still there?" question down; at zero the visit ends.
  useEffect(() => {
    if (askLeft === null) return;
    if (askLeft <= 0) {
      askRef.current = false;
      setAskLeft(null);
      goIdle();

      return;
    }
    const t = setTimeout(() => setAskLeft((n) => (n === null ? null : n - 1)), 1000);

    return () => clearTimeout(t);
  }, [askLeft, goIdle]);

  const stillHere = useCallback(() => {
    askRef.current = false;
    setAskLeft(null);
    startTimer();
  }, [startTimer]);

  // Dismiss idle screen → hide overlay and restart timer for current page.
  const handleDismiss = useCallback(() => {
    idleRef.current = false;
    setShowIdle(false);
    startTimer();
  }, [startTimer]);

  return (
    <>
      {/*
       * Portrait shell — fixed to viewport height, centred, scrollable inside.
       *
       * Real mismatch found and fixed 2026-08-11, on a screenshot taken at the
       * kiosk's actual resolution: this was capped at 600px, justified by a
       * comment about "a 15.6-inch landscape touchscreen". The real target is
       * 1080x1920 portrait — that is what the hardware is, and every page of
       * the design reference deck is exported at exactly that size. The 600px
       * cap meant every kiosk screen rendered as a narrow column with large
       * dead bands either side, which is the single biggest reason the kiosk
       * read as "a phone page on a big display" rather than a kiosk UI.
       *
       * 1080 is the real device width, so on the kiosk itself this is now a
       * no-op (full bleed) while still keeping the layout sane if someone opens
       * it on a wide desktop monitor during development.
       */}
      <div
        style={{
          position: "relative",
          flex: 1,
          height: "100%",
          maxWidth: 1080,
          width: "100%",
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflowY: "auto",
            overflowX: "hidden",
          }}
        >
          {/*
           * Entrance only - no AnimatePresence exit (2026-10-03, prompt 19).
           * App Router `children` follow the URL, so while an exit played, the
           * EXITING layer re-rendered the NEW page: every client-side
           * navigation mounted the incoming page twice, once invisibly. In one
           * session that hidden copy consumed /guest/new's one-time PIN, ended
           * the visit under the receipts before they read it, and took
           * /auth/linked's guest offer (and minted a spare pairing code on
           * every /auth). Freezing the router context fixes it only through a
           * Next.js internal that broke server rendering on 15.5.9, so the
           * exit is dropped instead: the old page goes at once, the new one
           * still rises in.
           */}
          <motion.div
            key={pathname}
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: 20 }}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: "100%",
            }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        </div>
      </div>

      {/* "Are you still there?" - the visit ends when the count reaches zero */}
      {askLeft !== null && (
        <div
          aria-live="assertive"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-8"
          role="alertdialog"
        >
          <div className="w-full max-w-xl rounded-3xl bg-ec-ground p-10 text-center text-ec-ink shadow-2xl">
            <h2 className="text-5xl font-extrabold">Are you still there?</h2>
            <p className="mt-4 text-2xl">
              Your visit ends in {askLeft} second{askLeft === 1 ? "" : "s"}.
            </p>
            <button
              className="mt-8 min-h-20 w-full rounded-full bg-ec-cta px-8 text-3xl font-bold text-ec-on-cta"
              type="button"
              onClick={stillHere}
            >
              I&apos;m still here
            </button>
          </div>
        </div>
      )}

      {/* Idle overlay — covers full viewport only when triggered */}
      <AnimatePresence>
        {showIdle && (
          <motion.div
            key="idle"
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            // A flex COLUMN: KioskStage sizes itself with flex-1, so in a
            // plain block this overlay collapsed to 0 height and clipped the
            // whole attract loop away — the video played, unseen.
            className="flex flex-col"
            style={{ position: "fixed", inset: 0, zIndex: 50 }}
            transition={{ duration: 0.3 }}
          >
            <IdleScreen onDismiss={handleDismiss} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
