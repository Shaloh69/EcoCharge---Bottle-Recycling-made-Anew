"use client";
import type { Messages } from "@/lib/i18n/messages/en";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  IconBolt,
  IconBottle,
  IconClock,
  IconDroplet,
  IconFish,
  IconHandClick,
  IconLeaf,
  IconRecycle,
  IconTrash,
  IconUsers,
  IconWorld,
} from "@tabler/icons-react";

import { KioskStage } from "./KioskStage";

import { useI18n } from "@/lib/i18n";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { readSound } from "@/lib/sound";
import { INTRO_TEXT, playLine, stopSpeech } from "@/lib/speech";

/**
 * The attract loop (brief 16 §3.5 V2), shown after HOME_IDLE_MS on `/start`.
 *
 * One cycle: **the welcome video, then 4-6 silent pages**, the count rolled
 * fresh each time so a person waiting nearby does not see the same rhythm
 * twice. Then the video again. A touch anywhere leaves at once - that is the
 * whole interaction, and it is why the only words on screen are the hint.
 *
 * The video (`brand/tools/idle_video.py`, copied into public/ by
 * scripts/sync-brand-video.mjs) is pinned FLUSH RIGHT: Buer's fingertips
 * leave the source frame on the right in the first and last ~30 frames
 * (`rightEdgeFlush` in its json), so centring it would show a cut hand.
 *
 * Sound follows the machine's own setting (/diag, lib/sound.ts) and the
 * machine ships muted. Autoplay WITH sound is refused by the browser until
 * someone has interacted with the page, so the video starts muted and unmutes
 * only if the play call is accepted - a rejected promise would otherwise
 * leave a silent, frozen first frame, which is worse than a silent video.
 *
 * **The suit mascot has no video** (V4): when the 1-in-100 roll puts him on the
 * screen, the first phase of each cycle is his introduction instead - his line in
 * large type (the machine ships muted, so the words must be on screen) with his
 * cut-out bobbing at the bottom edge, and his voice if sound is on. Buer's video
 * never plays under him.
 *
 * Replaces the 2026-08-11 fact carousel: twelve emoji over twelve hard-coded
 * gradients, none of them from the palette (B2, B9). The words are kept -
 * they are the i18n catalog's, and they are good.
 */

type FactId = keyof Messages["idle"]["facts"];

/** The catalog's twelve, each with a Tabler icon (B9: one icon set). */
const FACTS: { id: FactId; Icon: typeof IconLeaf }[] = [
  { id: "years450", Icon: IconClock },
  { id: "tons8m", Icon: IconDroplet },
  { id: "only9", Icon: IconRecycle },
  { id: "freeCharging", Icon: IconBolt },
  { id: "pieces163m", Icon: IconWorld },
  { id: "sortRight", Icon: IconTrash },
  { id: "energy88", Icon: IconLeaf },
  { id: "marineLife", Icon: IconFish },
  { id: "segregate", Icon: IconRecycle },
  { id: "chargers4", Icon: IconBolt },
  { id: "startSmall", Icon: IconBottle },
  { id: "together", Icon: IconUsers },
];

/** How long one silent page holds. Long enough to read twice, unhurried. */
const PAGE_MS = 6_000;
const MIN_PAGES = 4;
const MAX_PAGES = 6;
/** Falls back to this if the video never reports its duration. */
const VIDEO_FALLBACK_MS = 11_000;
/** The mascot on a silent page: small, bottom-right, cut off the screen edge. */
const MASCOT_SCALE = 0.34;
/** The suit mascot's introduction: the line is ~2 s of speech; the rest is time to read it. */
const INTRO_MS = 5_500;
/** Bigger than a silent page, still clear of the hint's column (it ends at x=600). */
const INTRO_SCALE = 0.55;

/** A fresh shuffle each cycle, so the same four facts never repeat in order. */
function pick(count: number): typeof FACTS {
  const pool = [...FACTS];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.slice(0, count);
}

export function IdleScreen({ onDismiss }: { onDismiss: () => void }) {
  const { m } = useI18n();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<"video" | "facts">("video");
  const [page, setPage] = useState(0);
  const [cycle, setCycle] = useState(0);

  // Rolled once per cycle: how many silent pages this time round.
  const pages = useMemo(
    () =>
      pick(MIN_PAGES + Math.floor(Math.random() * (MAX_PAGES - MIN_PAGES + 1))),

    [cycle],
  );

  const toFacts = useCallback(() => {
    setPage(0);
    setPhase("facts");
  }, []);

  // The suit mascot's introduction, in place of the video (see the header).
  useEffect(() => {
    if (phase !== "video" || mascot !== "easterEgg") return;
    playLine("intro", "easterEgg");
    const id = setTimeout(toFacts, INTRO_MS);

    return () => {
      clearTimeout(id);
      stopSpeech();
    };
  }, [phase, cycle, mascot, toFacts]);

  // The video: start muted (autoplay rule), unmute only once it is playing
  // and only if this kiosk has sound turned on. Buer's only - and not before the
  // roll is in, or her video would start under a suit mascot about to appear.
  useEffect(() => {
    if (phase !== "video" || mascot !== "buer") return;
    const v = videoRef.current;

    if (!v) return;
    let cancelled = false;
    const guard = setTimeout(toFacts, VIDEO_FALLBACK_MS);

    v.currentTime = 0;
    v.muted = true;
    v.play()
      .then(() => {
        if (cancelled) return;
        const sound = readSound();

        if (!sound.muted) {
          v.volume = sound.volume;
          v.muted = false;
        }
        if (Number.isFinite(v.duration) && v.duration > 0) {
          clearTimeout(guard);
          setTimeout(toFacts, v.duration * 1000 + 200);
        }
      })
      .catch(() => {
        // Autoplay refused, or the file is missing: go straight to the pages
        // rather than hold a frozen frame.
        if (!cancelled) toFacts();
      });

    return () => {
      cancelled = true;
      clearTimeout(guard);
      v.pause();
    };
  }, [phase, cycle, mascot, toFacts]);

  // The silent pages, then back to the video for a fresh cycle.
  useEffect(() => {
    if (phase !== "facts") return;
    const id = setTimeout(() => {
      if (page + 1 < pages.length) {
        setPage((p) => p + 1);
      } else {
        setCycle((c) => c + 1);
        setPhase("video");
      }
    }, PAGE_MS);

    return () => clearTimeout(id);
  }, [phase, page, pages.length]);

  const fact = pages[Math.min(page, pages.length - 1)];
  const words = fact ? m.idle.facts[fact.id] : null;
  const Icon = fact?.Icon ?? IconLeaf;
  const who = mascot ?? "buer";
  const box = who === "buer" ? placement.default : placement.easterEgg;

  return (
    <KioskStage className="bg-ec-ground">
      {/* One target: the whole screen. Any touch leaves (V2). */}
      <button
        aria-label={m.idle.tap}
        className="absolute inset-0 cursor-pointer appearance-none border-0 bg-transparent p-0 text-left outline-none"
        type="button"
        onClick={() => {
          // A person is here: the machine stops talking at once (V3).
          stopSpeech();
          onDismiss();
        }}
      >
        <AnimatePresence mode="wait">
          {phase === "video" ? (
            <motion.div
              key="video"
              animate={{ opacity: 1 }}
              className="absolute inset-0"
              exit={{ opacity: 0 }}
              initial={{ opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.4 }}
            >
              {mascot === "easterEgg" && (
                <>
                  <img
                    aria-hidden
                    alt=""
                    className="pointer-events-none absolute select-none"
                    src="/brand/ecocharge-logo.svg"
                    style={{ left: 60, top: 60, width: 300, height: 88 }}
                  />
                  <p
                    className="absolute m-0 font-welcome text-ec-heading"
                    style={{
                      left: 80,
                      top: 470,
                      width: 920,
                      fontSize: 196,
                      fontWeight: 800,
                      lineHeight: 0.98,
                      textWrap: "balance",
                    }}
                  >
                    {INTRO_TEXT}
                  </p>
                  <img
                    aria-hidden
                    alt=""
                    className="mascot-bob pointer-events-none absolute select-none"
                    src="/brand/mascot-easter-egg.webp"
                    style={{
                      right: 0,
                      bottom: 0,
                      width: placement.easterEgg.w * INTRO_SCALE,
                      height: placement.easterEgg.h * INTRO_SCALE,
                    }}
                  />
                </>
              )}
              {/* The video is 1080x1920, the stage's own size, so it fills it.
                  Sized explicitly rather than `w-auto`: before the metadata
                  loads an auto width is 0, and the element measures as hidden.
                  If it is ever cropped, it crops from the LEFT - her
                  fingertips leave the frame on the right (rightEdgeFlush). */}
              {mascot === "buer" && (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  className="absolute inset-0 h-full w-full"
                  poster="/brand/video/idle-welcome-poster.webp"
                  preload="auto"
                  style={{ objectFit: "cover", objectPosition: "right bottom" }}
                >
                  <source
                    src="/brand/video/idle-welcome.webm"
                    type="video/webm"
                  />
                  <source
                    src="/brand/video/idle-welcome.mp4"
                    type="video/mp4"
                  />
                  {/* The machine ships muted, so for most people these captions
                    are the only way the welcome is spoken at all. Generated
                    from the video's own speech timings. */}
                  <track
                    default
                    kind="captions"
                    label="English"
                    src="/brand/video/idle-welcome.en.vtt"
                    srcLang="en"
                  />
                </video>
              )}
            </motion.div>
          ) : (
            <motion.div
              key={`fact-${cycle}-${page}`}
              animate={{ opacity: 1, y: 0 }}
              className="absolute inset-0"
              exit={{ opacity: 0, y: reduce ? 0 : -24 }}
              initial={{ opacity: 0, y: reduce ? 0 : 24 }}
              transition={{ duration: reduce ? 0 : 0.5 }}
            >
              <img
                aria-hidden
                alt=""
                className="pointer-events-none absolute select-none"
                src="/brand/ecocharge-logo.svg"
                style={{ left: 60, top: 60, width: 300, height: 88 }}
              />

              <div
                className="absolute flex flex-col items-center text-center"
                style={{ left: 120, right: 120, top: 520 }}
              >
                <span
                  aria-hidden
                  className="flex items-center justify-center rounded-full bg-ec-cta text-ec-on-cta"
                  style={{ width: 240, height: 240 }}
                >
                  <Icon size={132} stroke={1.8} />
                </span>
                <p
                  className="m-0 font-welcome text-ec-heading"
                  style={{
                    fontSize: 132,
                    fontWeight: 800,
                    lineHeight: 1,
                    marginTop: 64,
                  }}
                >
                  {words?.title}
                </p>
                <p
                  className="m-0 font-sans text-ec-ink"
                  style={{
                    fontSize: 46,
                    lineHeight: 1.35,
                    marginTop: 40,
                    maxWidth: 800,
                  }}
                >
                  {words?.message}
                </p>
              </div>

              {/* The mascot belongs on every screen she fits on (R7). No
                  sheet here to hide her waist cut, so she stands ON the
                  bottom edge and the cut runs off the screen. */}
              {mascot && (
                <img
                  aria-hidden
                  alt=""
                  className="mascot-bob pointer-events-none absolute select-none"
                  src={`/brand/${who === "buer" ? "mascot-default.webp" : "mascot-easter-egg.webp"}`}
                  style={{
                    right: 0,
                    bottom: 0,
                    width: box.w * MASCOT_SCALE,
                    height: box.h * MASCOT_SCALE,
                  }}
                />
              )}

              {/* Which page of this cycle - and the only motion on a silent
                  page, so it reads as "something is happening, wait". */}
              <div
                aria-hidden
                className="absolute inset-x-0 flex items-center justify-center"
                style={{ top: 1480, gap: 16 }}
              >
                {pages.map((f, i) => (
                  <span
                    key={f.id}
                    className={`block rounded-full ${i === page ? "bg-ec-cta" : "bg-ec-step"}`}
                    style={{
                      width: i === page ? 56 : 20,
                      height: 20,
                      transition: reduce ? "none" : "width 300ms ease",
                    }}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* The hint sits above both phases, always in the same place */}
        <motion.p
          animate={reduce ? undefined : { opacity: [0.55, 1, 0.55] }}
          className="absolute m-0 flex items-center font-label text-ec-heading"
          style={{
            left: 60,
            // Clear of the mascot's column on a silent page.
            right: 480,
            bottom: 120,
            gap: 20,
            fontSize: 40,
            fontWeight: 500,
          }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
        >
          <IconHandClick aria-hidden size={52} stroke={2} />
          {m.idle.tap}
        </motion.p>
      </button>
    </KioskStage>
  );
}
