"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { IconVideo } from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import placement from "@/lib/brand/mascot-placement.json";
import { useDatasetState } from "@/lib/dataset";
import { DatasetRecorder, type RecorderStatus } from "@/lib/datasetRecorder";
import { useI18n } from "@/lib/i18n";
import { useMascot } from "@/lib/mascot";

/**
 * The kiosk while the admin is gathering a dataset (user, 2026-10-12).
 *
 * To the public it is a closed-for-now screen: the mascot, one warm sentence,
 * nothing to tap. Underneath, this page is the RECORDER: it opens the camera,
 * records one uncut video and uploads it as it goes (lib/datasetRecorder.ts).
 * KioskRoot sends every other screen here while the session runs and sends
 * this one home when it ends, so the page only has to follow the server's
 * state: record while it is active, flush when it is closing.
 *
 * The small strip at the bottom is for the person running the session: the
 * camera preview (to check the framing) and the upload state. It is English
 * only, like /diag.
 */

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1", 10);
const CREST = 840;
/** Same placement as the outcome screens (`place_mascot.py --crest 840 --scale 0.56`). */
const MASCOT = {
  buer: { left: 247, top: 350 },
  easterEgg: { left: 10, top: 331 },
} as const;
const SCALE = 0.56;

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n > 1e8 ? 0 : 1)} MB`;
const clock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const two = (n: number) => String(n).padStart(2, "0");

  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

export default function DatasetPage() {
  const { m } = useI18n();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const dataset = useDatasetState();
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<DatasetRecorder | null>(null);

  // Follow the server: record while the session is active, flush when it ends.
  useEffect(() => {
    if (!dataset.known) return;
    if (dataset.active && !recorder.current) {
      recorder.current = new DatasetRecorder(KIOSK_ID, setStatus, () => video.current);
      void recorder.current.run();
    } else if (!dataset.active && recorder.current) {
      void recorder.current.stop();
    }
  }, [dataset.known, dataset.active]);

  // Leaving the page (a reload, a navigation) still lets the camera go.
  useEffect(
    () => () => {
      void recorder.current?.stop();
    },
    [],
  );

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  const mk = mascot ?? "buer";
  const box = mk === "buer" ? placement.default : placement.easterEgg;
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const recording = status?.phase === "recording";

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
                left: MASCOT[mk].left,
                top: MASCOT[mk].top,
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
                  alt=""
                  className="mascot-bob block h-full w-full"
                  src={`/brand/${mk === "buer" ? "mascot-default.webp" : "mascot-easter-egg.webp"}`}
                />
              )}
            </motion.div>
          }
          crest={CREST}
        />

        <motion.div
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center rounded-full bg-ec-warn text-ec-on-cta ring-[14px] ring-ec-step"
          style={{ left: 540 - 72, top: CREST - 60, width: 144, height: 144 }}
          transition={
            reduce ? { duration: 0 } : { type: "spring", bounce: 0.45, duration: 0.4 }
          }
          variants={{
            hidden: { opacity: 0, scale: 0.5 },
            shown: { opacity: 1, scale: 1 },
          }}
        >
          <IconVideo size={76} stroke={2.4} />
        </motion.div>

        <main className="pointer-events-none absolute inset-0">
          <div
            className="absolute inset-x-0 flex flex-col items-center px-16"
            role="status"
            style={{ top: 1040 }}
          >
            <motion.h1
              className="m-0 text-center font-welcome text-balance text-ec-heading"
              style={{ fontSize: 100, fontWeight: 800, lineHeight: 1 }}
              transition={t(0.18)}
              variants={rise}
            >
              {m.dataset.title}
            </motion.h1>
            <motion.p
              className="m-0 text-center font-sans text-ec-ink"
              style={{ maxWidth: 840, marginTop: 28, fontSize: 36, lineHeight: 1.35 }}
              transition={t(0.18)}
              variants={rise}
            >
              {m.dataset.sentence}
            </motion.p>
          </div>

          {/* For whoever is running the session: framing check and upload state. */}
          <div
            className="absolute flex items-center"
            style={{ left: 120, right: 120, top: 1640, gap: 32 }}
          >
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              className="rounded-2xl bg-ec-step object-cover"
              style={{ width: 256, height: 144 }}
            />
            <div className="font-sans text-ec-ink" style={{ fontSize: 26, lineHeight: 1.4 }}>
              <p className="m-0 flex items-center" style={{ gap: 12, fontWeight: 600 }}>
                <span
                  aria-hidden
                  className="inline-block rounded-full"
                  style={{
                    width: 16,
                    height: 16,
                    background: recording ? "currentcolor" : "transparent",
                    border: "3px solid currentcolor",
                    opacity: recording && Math.floor(now / 800) % 2 === 0 ? 1 : 0.4,
                  }}
                />
                {status?.message ?? "Starting"}
                {status?.startedAt ? ` · ${clock(now - status.startedAt)}` : ""}
              </p>
              <p className="m-0" style={{ opacity: 0.8 }}>
                {status
                  ? `Sent ${mb(status.uploadedBytes)} · waiting ${status.queued} · file ${status.video + 1}`
                  : "Waiting for the server"}
              </p>
            </div>
          </div>
        </main>
      </motion.div>
    </KioskStage>
  );
}
