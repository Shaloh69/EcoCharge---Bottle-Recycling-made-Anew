"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconArrowLeft,
  IconCheck,
  IconRefresh,
  IconVolume,
  IconVolumeOff,
  IconX,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { SensorReadout } from "@/components/kiosk/SensorReadout";
import { token } from "@/lib/api";
import { useSound } from "@/lib/sound";

/**
 * /diag - the technician's page, reached by a three-second press on the logo
 * on /start (there is no visible way in: a person at the machine should never
 * find this). Rebuilt on the kiosk tokens 2026-09-20 (brief 16 §5, §11).
 *
 * It answers the three questions someone with the lid open actually has, in
 * that order:
 *  1. Can this screen reach the two servers? (the checks, run on demand)
 *  2. What is the machine sensing right now? (SensorReadout - and since
 *     2026-09-20 it reads the per-sensor FAULT field, not a distance
 *     threshold: a real 483 cm echo was reported as "no echo" on 2026-09-19)
 *  3. Is the sound on? (brief §3.5 V3 - the setting lives here, and the
 *     machine ships muted)
 *
 * No mascot and no warmth on purpose: this is the one kiosk screen whose
 * reader is holding a screwdriver, and every pixel of decoration is a reading
 * that did not fit.
 */

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1", 10);

type Status = "idle" | "checking" | "ok" | "fail";

interface CheckResult {
  label: string;
  status: Status;
  detail: string;
}

const CHECKS: { key: string; label: string; endpoint: string; what: string }[] =
  [
    {
      key: "backend",
      label: "Backend API",
      endpoint: "/api/health-backend",
      what: "credits, sessions, the ports — nothing works without it",
    },
    {
      key: "ai",
      label: "AI scanner",
      endpoint: "/api/health-ai",
      what: "judges the bottle; deposits fail while it is down",
    },
  ];

export default function DiagPage() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [sound, setSound] = useSound();
  const [results, setResults] = useState<CheckResult[]>(
    CHECKS.map((c) => ({ label: c.label, status: "idle", detail: "not run" })),
  );
  const [running, setRunning] = useState(false);
  // Both telemetry endpoints are behind requireAuth, so a technician who
  // opened this page without a visit can read no sensors at all. Read after
  // mount: sessionStorage during render is a hydration mismatch.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => setSignedIn(Boolean(token.get())), []);

  const runChecks = useCallback(async () => {
    setRunning(true);
    setResults(
      CHECKS.map((c) => ({
        label: c.label,
        status: "checking",
        detail: "testing…",
      })),
    );

    const next = await Promise.all(
      CHECKS.map(async (c) => {
        const start = Date.now();

        try {
          const res = await fetch(c.endpoint, { cache: "no-store" });
          const ms = Date.now() - start;
          const data = await res.json();

          // `online: false` is this route's own verdict on the server behind
          // it — a 200 here does NOT mean the far end answered.
          if (data.online === false) {
            return {
              label: c.label,
              status: "fail" as Status,
              detail: data.error ?? `unreachable (${ms} ms)`,
            };
          }

          return {
            label: c.label,
            status: "ok" as Status,
            detail: `online, ${ms} ms${data.model ? ` · model ${data.model}` : ""}`,
          };
        } catch (e: unknown) {
          return {
            label: c.label,
            status: "fail" as Status,
            detail: e instanceof Error ? e.message : "network error",
          };
        }
      }),
    );

    setResults(next);
    setRunning(false);
  }, []);

  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const volumePct = Math.round(sound.volume * 100);

  return (
    <KioskStage className="bg-ec-ground">
      <motion.div
        animate="shown"
        className="absolute inset-0 text-ec-ink"
        initial="hidden"
        transition={{ staggerChildren: reduce ? 0 : 0.02 }}
      >
        <header
          className="absolute flex items-center justify-between"
          style={{ left: 60, right: 60, top: 48 }}
        >
          <div>
            <h1
              className="m-0 font-welcome text-ec-heading"
              style={{ fontSize: 64, fontWeight: 800, lineHeight: 1 }}
            >
              Kiosk diagnostics
            </h1>
            <p
              className="m-0 font-mono text-ec-muted"
              style={{ fontSize: 22, marginTop: 8 }}
            >
              kiosk #{KIOSK_ID} · technician screen
            </p>
          </div>
          <button
            className="flex items-center rounded-full bg-ec-panel font-label text-ec-text outline-none inset-ring-4 inset-ring-ec-step-ring transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97]"
            style={{ height: 88, padding: "0 32px", gap: 12, fontSize: 30 }}
            type="button"
            onClick={() => router.push("/start")}
          >
            <IconArrowLeft aria-hidden size={34} stroke={2.2} />
            Back to the start
          </button>
        </header>

        {/* The stage clips at 1920, and this page grows with every reading
            added to it - so it scrolls rather than hiding the last panel
            (the Sound section fell off the bottom on the first build). */}
        <main
          className="absolute overflow-y-auto overscroll-contain"
          style={{ left: 60, right: 60, top: 190, bottom: 40 }}
        >
          {/* 1. The two servers */}
          <motion.section
            aria-label="Service checks"
            className="rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
            style={{ padding: "28px 36px" }}
            transition={t(0.18)}
            variants={rise}
          >
            <div className="flex items-center justify-between">
              <h2
                className="m-0 font-label text-ec-text"
                style={{ fontSize: 32, fontWeight: 600 }}
              >
                Services
              </h2>
              <button
                className="flex items-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed disabled:bg-ec-step disabled:text-ec-muted"
                disabled={running}
                style={{ height: 80, padding: "0 30px", gap: 12, fontSize: 28 }}
                type="button"
                onClick={() => void runChecks()}
              >
                <IconRefresh
                  aria-hidden
                  className={running && !reduce ? "animate-spin" : undefined}
                  size={32}
                  stroke={2.2}
                />
                {running ? "Testing…" : "Run the checks"}
              </button>
            </div>

            <ul className="m-0 list-none p-0" style={{ marginTop: 14 }}>
              {results.map((r, i) => (
                <li
                  key={r.label}
                  className="flex items-center border-b-2 border-dashed border-ec-line last:border-b-0"
                  style={{ gap: 22, padding: "16px 0" }}
                >
                  <span
                    aria-hidden
                    className={`flex shrink-0 items-center justify-center rounded-full ${
                      r.status === "ok"
                        ? "bg-ec-cta text-ec-on-cta"
                        : r.status === "fail"
                          ? "bg-ec-danger text-ec-on-cta"
                          : "bg-ec-step text-ec-muted"
                    }`}
                    style={{ width: 64, height: 64 }}
                  >
                    {r.status === "ok" ? (
                      <IconCheck size={38} stroke={3} />
                    ) : r.status === "fail" ? (
                      <IconX size={38} stroke={3} />
                    ) : (
                      <IconRefresh
                        className={
                          r.status === "checking" && !reduce
                            ? "animate-spin"
                            : undefined
                        }
                        size={34}
                        stroke={2.2}
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className="block font-label text-ec-text"
                      style={{ fontSize: 30, fontWeight: 600 }}
                    >
                      {r.label}
                    </span>
                    <span
                      className="block font-sans text-ec-muted"
                      style={{ fontSize: 22, marginTop: 2 }}
                    >
                      {CHECKS[i].what}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 text-right font-mono ${
                      r.status === "ok"
                        ? "text-ec-cta"
                        : r.status === "fail"
                          ? "text-ec-danger"
                          : "text-ec-muted"
                    }`}
                    style={{ fontSize: 24, maxWidth: 420 }}
                  >
                    {r.detail}
                  </span>
                </li>
              ))}
            </ul>
          </motion.section>

          {/* 2. What the machine senses (its own panel, always live) */}
          <motion.div
            style={{ marginTop: 26 }}
            transition={t(0.18)}
            variants={rise}
          >
            {signedIn === null ? null : signedIn === false ? (
              // Not a fault: say which it is. A wall of MISSING here would
              // read as a dead machine, which is the exact confusion this
              // panel exists to prevent. (Nothing renders until the token
              // check resolves - mounting SensorReadout first fired a request
              // that 401'd in the console.)
              <section
                aria-label="Live sensors"
                className="rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
                style={{ padding: "28px 36px" }}
              >
                <h2
                  className="m-0 font-label text-ec-text"
                  style={{ fontSize: 32, fontWeight: 600 }}
                >
                  Live sensors
                </h2>
                <p
                  className="m-0 font-sans text-ec-ink"
                  style={{ fontSize: 26, lineHeight: 1.4, marginTop: 10 }}
                >
                  Not readable from here: the telemetry endpoints need a
                  visit&apos;s token, and this page was opened without one.
                  Start a visit on the start screen and open this page again, or
                  read the machine from the admin console.
                </p>
              </section>
            ) : (
              <SensorReadout kioskId={KIOSK_ID} />
            )}
          </motion.div>

          {/* 3. Sound (V3). The clips are not built yet; the setting is, so a
              machine can be silenced the moment they land. */}
          <motion.section
            aria-label="Sound"
            className="rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
            style={{ marginTop: 26, padding: "28px 36px" }}
            transition={t(0.18)}
            variants={rise}
          >
            <div className="flex items-center" style={{ gap: 26 }}>
              <span
                aria-hidden
                className={`flex shrink-0 items-center justify-center rounded-full ${
                  sound.muted
                    ? "bg-ec-step text-ec-muted"
                    : "bg-ec-cta text-ec-on-cta"
                }`}
                style={{ width: 88, height: 88 }}
              >
                {sound.muted ? (
                  <IconVolumeOff size={48} stroke={2.2} />
                ) : (
                  <IconVolume size={48} stroke={2.2} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  className="m-0 font-label text-ec-text"
                  style={{ fontSize: 32, fontWeight: 600 }}
                >
                  Sound
                </h2>
                <p
                  className="m-0 font-sans text-ec-muted"
                  style={{ fontSize: 22, marginTop: 4 }}
                >
                  The machine ships muted. This setting stays on this kiosk.
                </p>
              </div>
              <button
                aria-pressed={!sound.muted}
                className="flex shrink-0 items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
                style={{ height: 80, padding: "0 32px", fontSize: 28 }}
                type="button"
                onClick={() => setSound({ ...sound, muted: !sound.muted })}
              >
                {sound.muted ? "Turn sound on" : "Mute"}
              </button>
            </div>

            <div
              className="flex items-center"
              style={{ gap: 22, marginTop: 20 }}
            >
              <label
                className="shrink-0 font-sans text-ec-muted"
                htmlFor="diag-volume"
                style={{ fontSize: 24 }}
              >
                Volume
              </label>
              <input
                className="h-4 flex-1 cursor-pointer appearance-none rounded-full bg-ec-step accent-ec-cta outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading disabled:opacity-40"
                disabled={sound.muted}
                id="diag-volume"
                max={100}
                min={0}
                step={5}
                type="range"
                value={volumePct}
                onChange={(e) =>
                  setSound({ ...sound, volume: Number(e.target.value) / 100 })
                }
              />
              <span
                className="w-24 shrink-0 text-right font-mono text-ec-heading"
                style={{ fontSize: 26, fontWeight: 600 }}
              >
                {sound.muted ? "muted" : `${volumePct}%`}
              </span>
            </div>
          </motion.section>
        </main>
      </motion.div>
    </KioskStage>
  );
}
