"use client";
import { useRef, useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconBottle,
  IconCamera,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { VisitHeader } from "@/components/kiosk/VisitHeader";
import { useAiHealth } from "@/hooks/useAiHealth";
import { useMachineState } from "@/hooks/useMachineState";
import { getBinWaitMs } from "@/lib/dataset";
import {
  detectBottle,
  kioskApi,
  leaveToStart,
  NO_SENSORS,
  openKioskSSE,
  sensorsFromEvent,
  session,
  type BinStatus,
  type DetectionResult,
  type KioskSensors,
  type KioskSSEEvent,
} from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { useSuspendIdle } from "@/lib/idle-suspend";
import { useI18n } from "@/lib/i18n";
import {
  classifyScanFailure,
  rejectionCopy,
  type RejectReason,
  type ScanAttempt,
} from "@/lib/rejection";

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1");

/**
 * Accept floor — decided 2026-08-20 (user): 0.5, reconciled with the AI
 * server's CONF_THRESHOLD (server_AI/app/inference.py), which was raised from
 * 0.40 to match. Below this the bottle is auto-rejected with a retry prompt
 * (the Phase D decision: no hold-for-review queue); accepted deposits with
 * confidence < 0.70 remain visible in the admin ml-review audit trail.
 * If this ever changes, change CONF_THRESHOLD with it — one number, two homes.
 */
const ACCEPT_CONFIDENCE = 0.5;
// Since firmware 5.13.0 the belt moves ONCE (0.5 s) when a bottle arrives and
// then stays stopped, so there is only one bottle position to look at. A few
// looks at the same still bottle are enough; more would just repeat.
const MAX_RETRIES = 3;
const RESCAN_GAP_MS = 700; // between looks at the still bottle
// How long to wait for the board's `nudge_done` (belt stopped) before looking
// anyway: the 0.5 s move plus the board -> bridge -> API -> here trip.
const FIRST_STOP_WAIT_MS = 3000;
// After a rejection the belt holds until the kiosk says it is empty.
const CLEAR_CHECK_MS = 1200; // one camera look per this long
const CLEAR_CONFIRMS = 3; // consecutive empty looks (AND the entrance sensor)
const CLEAR_GIVE_UP_MS = 120_000; // then leave; the board frees itself later

type Phase =
  | "waiting" // idle — watching for bottle at entrance
  | "scanning" // bottle detected — running scan loop
  | "approved" // AI passed — waiting for bin confirmation
  | "bin_confirmed" // bin sensor fired — credits awarded
  | "retrieve" // AI said no - belt held, person must take the bottle back
  | "rejected" // AI failed all retries OR bin timeout
  | "error";

function DepositContent() {
  const router = useRouter();
  const params = useSearchParams();
  const mode = params.get("mode") ?? "charge";

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scanActive = useRef(false); // prevents overlapping scan loops

  // phaseRef mirrors phase state so SSE handler always sees current value
  // without needing to be in the useEffect dependency array (avoids reconnects)
  const phaseRef = useRef<Phase>("waiting");
  const lastResultRef = useRef<DetectionResult | null>(null);
  // Latest entrance-sensor state from the event stream, read by the loop that
  // waits for the belt to be emptied.
  const entranceBlockedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>("waiting");
  const [attempt, setAttempt] = useState(0);
  /** True once the camera has really produced frames, not just been asked for. */
  const [camLive, setCamLive] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Waiting for bottle…");
  const [credits, setCredits] = useState(0);
  const [binPending, setBinPending] = useState(false);
  const [binLevel, setBinLevel] = useState<number | null>(null);
  // Tracked alongside the level so the gauge can say WHY it has no number.
  const [binStatus, setBinStatus] = useState<BinStatus>("no_reading");
  // What went wrong when phase is "error" (KIOSK-EVENTS.md F1, F4).
  const [errorKind, setErrorKind] = useState<"camera" | "server" | "session">(
    "server",
  );
  // The machine's sensors from this page's own event stream, judged by the
  // same rules as the hub (K4: a fault while waiting stops the deposit).
  const [sensors, setSensors] = useState<KioskSensors>(NO_SENSORS);

  /**
   * Resolved when the firmware says the belt has stopped.
   *
   * The scan loop used to wait a blind SCAN_INTERVAL_MS, free-running against
   * the firmware's own 2 s nudge timer. Two independent 2 s timers drift, so a
   * capture could land inside the 300 ms window while the bottle was MOVING —
   * a blurred frame sent to the classifier, with nothing anywhere recording
   * that as the reason a scan failed. ESP32-A 5.7.0 emits `nudge_done` the
   * instant it stops the belt; this is where that lands.
   */
  const nudgeWaiterRef = useRef<(() => void) | null>(null);

  // The scan loop is a long-lived async callback; read the language through a
  // ref so a switch mid-scan is honoured without re-creating the loop.
  const { m } = useI18n();
  const mRef = useRef(m);

  useEffect(() => {
    mRef.current = m;
  }, [m]);

  // Suspend the kiosk-wide idle timer during SCANNING and bin-confirmation
  // (approved, while binPending is true) — docs/planning/02-design-mandate.md
  // SS4.2: a user is *supposed* to stand still and not touch the screen
  // during these states, which is exactly when a generic activity-based
  // idle timer would otherwise misfire.
  useSuspendIdle(
    phase === "scanning" ||
      phase === "retrieve" ||
      (phase === "approved" && binPending),
  );

  // Keep phaseRef in sync with phase state
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // ── Camera init ────────────────────────────────────────────────────────────
  // Explicit resolution constraints — docs/planning/07-ai-detection-improvements.md
  // flagged unconstrained getUserMedia as a real contributor to inconsistent
  // detection (some cameras default to a low resolution that loses detail
  // before the frame ever reaches YOLO). `ideal` degrades gracefully instead
  // of throwing OverconstrainedError on cameras that can't hit 1280x720.
  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      .then((stream) => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      // F4: this used to set a status line and leave the page waiting for a
      // bottle it could never see. Now it is an outcome with a countdown.
      .catch(() => {
        setErrorKind("camera");
        setPhase("error");
      });

    return () => {
      if (videoRef.current?.srcObject) {
        (videoRef.current.srcObject as MediaStream)
          .getTracks()
          .forEach((t) => t.stop());
      }
    };
  }, []);

  // ── Capture a single JPEG frame from the camera ────────────────────────────
  const captureFrame = useCallback(async (): Promise<Blob> => {
    const video = videoRef.current!;
    const canvas = canvasRef.current!;

    // Bug fix: ensure the video has produced at least one frame before drawing.
    // readyState < 2 (HAVE_CURRENT_DATA) means the stream hasn't started yet
    // → canvas.drawImage would produce a black frame that YOLO cannot detect.
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      throw new Error("Camera not ready");
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0);

    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error("Canvas toBlob returned null")),
        "image/jpeg",
        0.9,
      ),
    );
  }, []);

  // ── Sharpness score (variance of Laplacian, the standard cheap blur metric) ──
  // Run on a small downsampled grayscale copy so this stays fast — we only
  // need a relative ranking between a handful of frames, not a precise score.
  const sharpnessScore = useCallback((blob: Blob): Promise<number> => {
    return new Promise((resolve) => {
      const img = new Image();

      img.onload = () => {
        const w = 160;
        const h = Math.round((img.height / img.width) * w) || 90;
        const c = document.createElement("canvas");

        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;

        ctx.drawImage(img, 0, 0, w, h);
        const gray = new Float32Array(w * h);
        const { data } = ctx.getImageData(0, 0, w, h);

        for (let i = 0; i < w * h; i++) {
          const o = i * 4;

          gray[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
        }
        let sum = 0;
        let sumSq = 0;
        let n = 0;

        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            const lap =
              4 * gray[i] -
              gray[i - 1] -
              gray[i + 1] -
              gray[i - w] -
              gray[i + w];

            sum += lap;
            sumSq += lap * lap;
            n++;
          }
        }
        const mean = sum / n;

        resolve(sumSq / n - mean * mean); // variance
      };
      img.onerror = () => resolve(0);
      img.src = URL.createObjectURL(blob);
    });
  }, []);

  // ── Best-of-N capture — mitigates motion blur from the conveyor's nudge ────
  // docs/planning/07-ai-detection-improvements.md flagged single-frame capture
  // as a real reliability gap: the belt is physically moving during the nudge
  // window, so any one frame can land mid-motion. Grabs N frames a short beat
  // apart (all local, no AI calls yet) and sends only the sharpest one —
  // cheaper than calling the AI server N times per attempt.
  const captureBestFrame = useCallback(
    async (n = 3, spacingMs = 100): Promise<Blob> => {
      const frames: Blob[] = [];

      for (let i = 0; i < n; i++) {
        frames.push(await captureFrame());
        if (i < n - 1) await new Promise((r) => setTimeout(r, spacingMs));
      }
      const scores = await Promise.all(frames.map(sharpnessScore));
      let bestIdx = 0;

      for (let i = 1; i < scores.length; i++) {
        if (scores[i] > scores[bestIdx]) bestIdx = i;
      }
      console.log(
        `[Stage 1] Best-of-${n} frame selected: #${bestIdx + 1} (scores=${scores.map((s) => s.toFixed(1)).join(",")})`,
      );

      return frames[bestIdx];
    },
    [captureFrame, sharpnessScore],
  );

  // ── Rejected → result screen, carrying the reason ──────────────────────────
  const goToRejected = useCallback(
    (reason: RejectReason, bestConfidence: number | null = null) => {
      const q = new URLSearchParams({ mode, status: "rejected", reason });

      if (bestConfidence !== null) {
        q.set("conf", bestConfidence.toFixed(2));
      }
      router.push(`/session/result?${q.toString()}`);
    },
    [mode, router],
  );

  // ── Wait for the belt to be emptied after a rejection ──────────────────────
  // "PLEASE GET THE BOTTLE" stays up and the AI keeps looking: a new bottle is
  // only allowed once the camera sees no bottle AND no other object (a can
  // comes back as non_pet) for several looks in a row, and the entrance
  // sensor is clear. Returns true if the belt was cleared, false if it gave up.
  // An AI or camera error is "don't know", never "empty".
  const waitForEmptyBelt = useCallback(
    async (sid: string): Promise<boolean> => {
      const started = Date.now();
      let empty = 0;

      while (Date.now() - started < CLEAR_GIVE_UP_MS) {
        await new Promise((r) => setTimeout(r, CLEAR_CHECK_MS));
        try {
          const blob = await captureFrame();
          const r = await detectBottle(blob, sid);
          const somethingThere = r.detected || r.non_pet === true;

          if (somethingThere || entranceBlockedRef.current) {
            empty = 0;
          } else {
            empty++;
          }
        } catch {
          empty = 0;
        }
        if (empty >= CLEAR_CONFIRMS) {
          try {
            await kioskApi.clearBelt(parseInt(sid));

            return true;
          } catch {
            empty = 0; // could not tell the board; keep trying
          }
        }
      }

      return false;
    },
    [captureFrame],
  );

  // ── Scan loop — up to MAX_RETRIES looks at the still bottle ─────────────────
  // The belt moved once (0.5 s) and stopped; the first look waits for the
  // board's `nudge_done`, the rest just re-look after a short gap.
  const runScanLoop = useCallback(async () => {
    if (scanActive.current) return;
    scanActive.current = true;

    const sid = session.get();

    if (!sid) {
      setErrorKind("session");
      setPhase("error");
      setStatusMsg("No session");
      scanActive.current = false;

      return;
    }

    let result: DetectionResult | null = null;
    // Every attempt's outcome, so a failed loop can say WHY it failed.
    const attempts: ScanAttempt[] = [];

    for (let i = 1; i <= MAX_RETRIES; i++) {
      setAttempt(i);
      setStatusMsg(`Scanning… attempt ${i} of ${MAX_RETRIES}`);

      // First look: wait for the belt to actually stop, not for a guess. The
      // board may already have sent `nudge_done` before this loop started, so
      // the wait is capped; later looks only need a short gap.
      if (i === 1) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            nudgeWaiterRef.current = null;
            resolve();
          };

          nudgeWaiterRef.current = finish;
          setTimeout(finish, FIRST_STOP_WAIT_MS);
        });
      } else {
        await new Promise((r) => setTimeout(r, RESCAN_GAP_MS));
      }

      try {
        const blob = await captureBestFrame();

        console.log(
          `[Stage 1] Frame captured — ${blob.size} bytes, attempt ${i}/${MAX_RETRIES}`,
        );

        result = await detectBottle(blob, sid);
        attempts.push({
          ok: true,
          detected: result.detected,
          confidence: result.confidence,
        });
        console.log(
          `[Stage 3→kiosk] Detection result — detected=${result.detected} conf=${result.confidence} brand=${result.brand} vol=${result.volume_ml}mL`,
        );
      } catch (err) {
        console.warn(
          `[Stage 1] Attempt ${i} failed — ${(err as Error).message}`,
        );
        setStatusMsg(`Attempt ${i} failed — retrying`);
        attempts.push({ ok: false });
        // Two failures and nothing judged yet: the scanner is down, not the
        // bottle. Say so now (matrix D6, ~30 s) instead of after all six
        // tries (~88 s with a hung AI server).
        if (attempts.length >= 2 && attempts.every((a) => !a.ok)) break;
        continue;
      }

      if (result.detected && result.confidence >= ACCEPT_CONFIDENCE) {
        // ── AI Approved ──────────────────────────────────────────────────────
        lastResultRef.current = result;
        console.log(
          `[Stage 4] Bottle approved — sending to server | brand=${result.brand} vol=${result.volume_ml}mL conf=${result.confidence}`,
        );
        setPhase("approved");
        setBinPending(true);
        setStatusMsg("Bottle approved! Dropping into bin…");

        try {
          await kioskApi.approveBottle(
            parseInt(sid),
            result.brand ?? null,
            result.volume_ml ?? null,
            result.condition ?? null,
            result.confidence,
          );
        } catch (err) {
          /**
           * Real gap closed 2026-08-11: the server has refused deposits at bin
           * level >= 95% with `409 {error:"bin_full"}` since the security pass,
           * but nothing in this app had ever looked at that response — a grep
           * for `bin_full` across client/kiosk_web returned nothing. A user at
           * a full kiosk therefore saw a generic "Failed to contact server",
           * which is both wrong (the server answered fine) and a dead end.
           * SS4.4 specifies a real screen for this; route to it.
           */
          const msg = (err as Error)?.message ?? "";

          if (msg.includes("bin_full")) {
            scanActive.current = false;
            router.push("/session/bin-full");

            return;
          }
          setErrorKind("server");
          setPhase("error");
          setStatusMsg("Failed to contact server");
        }

        scanActive.current = false;

        return; // SSE listener handles the rest
      }
    }

    // ── All retries exhausted — Rejected ─────────────────────────────────────
    // Classified, not generic: an AI outage, an empty frame and a
    // low-confidence bottle each need different advice (lib/rejection.ts).
    const failure = classifyScanFailure(attempts);

    console.log(
      `[Stage 4] Bottle rejected — reason=${failure.reason} best=${failure.bestConfidence ?? "-"} attempts=${attempts.length}`,
    );
    setPhase("retrieve");
    setStatusMsg(
      rejectionCopy(
        failure.reason,
        failure.bestConfidence,
        ACCEPT_CONFIDENCE,
        mRef.current,
      ).title,
    );

    try {
      // Still sent for an outage: the bottle is physically on the belt. The
      // board now holds the belt stopped; it is NOT reversed any more.
      await kioskApi.rejectBottle(parseInt(sid));
    } catch {
      /* best-effort */
    }

    // Keep checking until the belt is empty, then (and only then) free the
    // machine for the next bottle.
    await waitForEmptyBelt(sid);

    scanActive.current = false;
    goToRejected(failure.reason, failure.bestConfidence);
  }, [captureBestFrame, goToRejected, waitForEmptyBelt]);

  // ── SSE listener — responds to bottle events from ESP32 telemetry ──────────
  // Bug fix: phase is NOT in the dependency array.
  // Instead we read phaseRef.current inside the handler so we always see the
  // current phase without tearing down and rebuilding the SSE connection on
  // every setPhase() call (which would cause bottleAtEntrance/bottleInBin
  // events to be missed during the brief reconnect window).
  useEffect(() => {
    const unsubscribe = openKioskSSE(KIOSK_ID, (event: KioskSSEEvent) => {
      if (event.type === "nudgeDone" && nudgeWaiterRef.current) {
        const fire = nudgeWaiterRef.current;

        nudgeWaiterRef.current = null;
        fire();
      }
      const s = sensorsFromEvent(event);

      if (s) setSensors(s);
      if (event.bottleAtEntrance !== undefined) {
        entranceBlockedRef.current = event.bottleAtEntrance === true;
      }
      if (event.binLevel !== undefined) setBinLevel(event.binLevel ?? null);
      if (event.binStatus !== undefined) setBinStatus(event.binStatus);

      // bottleAtEntrance — auto-trigger scan when ESP32 detects bottle
      if (event.bottleAtEntrance === true && phaseRef.current === "waiting") {
        setPhase("scanning");
        setStatusMsg("Bottle detected! Starting scan…");
        runScanLoop();

        return;
      }

      // bottleInBin — bin sensor confirmation from ESP32
      if (event.type === "bottleInBin") {
        console.log(
          `[Stage 6→kiosk] SSE bottleInBin received — confirmed=${event.confirmed} credits=${event.credits_awarded ?? 0}`,
        );
        setBinPending(false);

        if (event.confirmed) {
          const awarded = event.credits_awarded ?? 0;

          setCredits(awarded);
          setPhase("bin_confirmed");
          setStatusMsg(`Bottle received! +${awarded} credits earned.`);

          setTimeout(() => {
            const ai = lastResultRef.current;

            sessionStorage.setItem(
              "lastDeposit",
              JSON.stringify({
                credits_awarded: awarded,
                brand: ai?.brand ?? null,
                volume_ml: ai?.volume_ml ?? null,
              }),
            );
            router.push(`/session/result?mode=${mode}&status=accepted`);
          }, 2500);
        } else {
          setPhase("rejected");
          setStatusMsg("Bottle not detected in bin. No credits awarded.");
          setTimeout(() => goToRejected("bin_not_detected"), 2500);
        }
      }
    });

    return unsubscribe;
  }, [mode, router, runScanLoop]);

  // ── Bin confirmation timeout — fallback if SSE misses the event ────────────
  useEffect(() => {
    if (!binPending) return;
    const timer = setTimeout(() => {
      if (binPending) {
        setPhase("rejected");
        setBinPending(false);
        setStatusMsg("Bin confirmation timed out. No credits awarded.");
        setTimeout(() => goToRejected("bin_timeout"), 2000);
      }
    // Must outlast the board's own worst case, so its verdict ("not detected")
    // wins over this fallback: approve_bottle delivery (bridge polls ~2 s) +
    // the bin wait + the second look + the settle pause + one telemetry
    // cycle. 18 s at the factory settings; since 2026-10-12 the server works
    // it out from the admin's conveyor settings (services/conveyorFields.ts
    // binWaitMs) and the root screen polls it in.
    }, getBinWaitMs());

    return () => clearTimeout(timer);
  }, [binPending, mode, router]);

  // ── The machine, judged like the hub judges it (K4) ───────────────────────
  // While waiting for a bottle, a fault that makes a deposit impossible (the
  // slot cannot see, the bin cannot count, the machine went quiet, the bin is
  // full, the scanner is down) ends this screen with a fault outcome instead
  // of leaving someone to feed a bottle into a machine that cannot take it.
  // Mid-scan and mid-bin-wait the flow's own outcomes and timers decide.
  const ai = useAiHealth();
  const machine = useMachineState(sensors, ai);
  const fault = phase === "waiting" ? machine.deposit : null;

  const mascot = useMascot();
  const reduce = useReducedMotion();

  if (phase === "error") {
    const copy =
      errorKind === "camera"
        ? {
            title: "The scanner camera is off",
            sentence:
              "It isn't anything you did — the camera isn't available, so no bottle can be checked right now.",
          }
        : errorKind === "session"
          ? {
              title: "Let's start again",
              sentence:
                "Your visit had already ended, so this deposit couldn't be linked to you.",
            }
          : {
              title: "I can't reach the server",
              sentence:
                "Your bottle was checked, but I couldn't save it just now. Please try again in a moment.",
            };

    return (
      <OutcomeScreen
        action={{
          label: "Back to my credits",
          icon: <IconArrowBackUp aria-hidden size={40} stroke={2.2} />,
          onPress: () => router.push("/session"),
        }}
        seconds={10}
        sentence={copy.sentence}
        timeoutLabel="Back to the start in"
        title={copy.title}
        tone="fault"
        onTimeout={() => void leaveToStart()}
      />
    );
  }

  if (fault) {
    return (
      <OutcomeScreen
        action={{
          label: "Back to my credits",
          icon: <IconArrowBackUp aria-hidden size={40} stroke={2.2} />,
          onPress: () => router.push("/session"),
        }}
        seconds={10}
        sentence={`${fault.text} Your credits are safe on your account.`}
        timeoutLabel="Back to the start in"
        title="Deposits are paused"
        tone={fault.tone}
        onTimeout={() => void leaveToStart()}
      />
    );
  }

  const mk = mascot ?? "buer";
  const box = mk === "buer" ? placement.default : placement.easterEgg;
  const lay = DEPOSIT_LAYOUT[mk];
  const textRight = lay.textSide === "right";
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const words: Record<Phase, { title: string; sentence: string }> = {
    waiting: {
      title: "Put your bottle in the slot",
      sentence: "One plastic bottle, label facing the camera.",
    },
    scanning: {
      title: "Checking your bottle…",
      sentence: "Please leave it where it is — this takes a few seconds.",
    },
    retrieve: {
      title: "PLEASE GET THE BOTTLE",
      sentence:
        "We couldn't accept it. Take it off the belt, and you can try again.",
    },
    approved: {
      title: "Nice one! Dropping it in…",
      sentence: "Checking that the bin got it — this takes a few seconds.",
    },
    bin_confirmed: {
      title: `+${credits} ${credits === 1 ? "credit" : "credits"}!`,
      sentence: "Your bottle is in the bin. Thank you!",
    },
    rejected: { title: "One moment…", sentence: statusMsg },
    error: { title: "", sentence: "" },
  };
  const w = words[phase];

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
                width: box.w * DEPOSIT_SCALE,
                height: box.h * DEPOSIT_SCALE,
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
                    mk === "buer"
                      ? "Buer, the EcoCharge mascot, holding a bottle"
                      : "The EcoCharge mascot, a man in a suit"
                  }
                  className="mascot-bob block h-full w-full"
                  src={`/brand/${mk === "buer" ? "mascot-default.webp" : "mascot-easter-egg.webp"}`}
                />
              )}
            </motion.div>
          }
          crest={DEPOSIT_CREST}
        />

        <VisitHeader />

        <main className="pointer-events-none absolute inset-0">
          <motion.div
            className={`absolute ${textRight ? "text-right" : ""}`}
            style={{
              ...(textRight ? { right: 60 } : { left: 64 }),
              top: 190,
              width: 480,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <h1
              aria-live="polite"
              className="m-0 font-welcome text-ec-heading"
              style={{ fontSize: 84, fontWeight: 800, lineHeight: 0.98 }}
            >
              {w.title}
            </h1>
            <p
              className="m-0 font-sans text-ec-ink"
              style={{ fontSize: 30, lineHeight: 1.35, marginTop: 18 }}
            >
              {w.sentence}
            </p>
          </motion.div>

          {/* The scanner window: the camera the AI looks through, framed by
              the same brackets as the start page's Scan step */}
          <motion.section
            aria-label="Scanner camera"
            className="absolute"
            style={{ left: 180, top: 680, width: 720, height: 540 }}
            transition={t(0.2)}
            variants={{
              hidden: { opacity: 0, scale: 0.97 },
              shown: { opacity: 1, scale: 1 },
            }}
          >
            <svg
              aria-hidden
              className="pointer-events-none absolute"
              fill="none"
              strokeLinecap="round"
              strokeWidth={8}
              style={{ inset: -26 }}
              viewBox="0 0 772 592"
            >
              {[
                "M4 76V4h72",
                "M696 4h72v72",
                "M768 516v72h-72",
                "M76 588H4v-72",
              ].map((d) => (
                <path
                  key={d}
                  className={
                    phase === "scanning"
                      ? "stroke-ec-cta"
                      : "stroke-ec-scan-frame"
                  }
                  d={d}
                />
              ))}
            </svg>
            <div className="absolute inset-0 overflow-hidden rounded-[32px] bg-ec-text">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover"
                onPlaying={() => setCamLive(true)}
              />
              {/* Two things taken from the template (REFERENCES.md): a dashed
                  region that says WHERE to hold the bottle, and a state badge
                  inside the view. Theirs shows camera-off; a kiosk camera that
                  is simply dead is the case worth showing, so ours lights only
                  once frames are really playing. */}
              <div
                aria-hidden
                className="pointer-events-none absolute rounded-[20px] border-2 border-dashed border-ec-scan-frame/70"
                style={{ inset: 56 }}
              />
              <span
                className="absolute flex items-center rounded-full bg-ec-text/70 font-sans text-ec-on-cta"
                role="status"
                style={{
                  left: 20,
                  top: 20,
                  gap: 10,
                  padding: "8px 18px",
                  fontSize: 22,
                }}
              >
                <span
                  aria-hidden
                  className={`block rounded-full ${camLive ? "slot-pulse bg-ec-cta" : "bg-ec-warn"}`}
                  style={{ width: 14, height: 14 }}
                />
                {camLive ? "Camera live" : "Starting the camera…"}
              </span>
              {phase === "scanning" && (
                <div
                  aria-hidden
                  className="scan-sweep absolute inset-x-0 h-1.5 bg-ec-blob"
                />
              )}
              {phase === "waiting" && (
                <div
                  aria-hidden
                  className="absolute inset-0 flex items-end justify-center"
                  style={{ paddingBottom: 28 }}
                >
                  <span
                    className="bottle-hint flex items-center justify-center rounded-full bg-ec-panel text-ec-icon-scan"
                    style={{ width: 96, height: 96 }}
                  >
                    <IconBottle size={60} stroke={2} />
                  </span>
                </div>
              )}
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </motion.section>

          {/* Progress while scanning; the bin while waiting for it */}
          <motion.div
            className="absolute inset-x-0 flex flex-col items-center"
            style={{ top: 1270, gap: 18 }}
            transition={t(0.18)}
            variants={rise}
          >
            {phase === "scanning" && (
              <>
                <div aria-hidden className="flex" style={{ gap: 12 }}>
                  {Array.from({ length: MAX_RETRIES }, (_, k) => (
                    <span
                      key={k}
                      className={`block rounded-full ${k < attempt ? "bg-ec-cta" : "bg-ec-step"}`}
                      style={{ width: 96, height: 14 }}
                    />
                  ))}
                </div>
                <p
                  className="m-0 font-sans text-ec-muted"
                  style={{ fontSize: 26 }}
                >
                  Look {Math.max(1, attempt)} of {MAX_RETRIES}
                </p>
              </>
            )}
            {(phase === "approved" || phase === "bin_confirmed") && (
              <BinMeter level={binLevel} status={binStatus} />
            )}
            {phase === "waiting" && (
              <div
                className="flex items-center font-sans text-ec-muted"
                style={{ gap: 12, fontSize: 26 }}
              >
                <IconCamera aria-hidden size={32} stroke={2.2} />
                The scan starts by itself when the bottle is in.
              </div>
            )}
          </motion.div>

          {/* Ways out and the manual fallback: only while nothing is moving */}
          {phase === "waiting" && (
            <>
              <motion.button
                className="pointer-events-auto absolute flex items-center justify-center rounded-full bg-ec-panel font-label text-ec-ink outline-none inset-ring-4 inset-ring-ec-step-ring transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97]"
                style={{
                  left: 240,
                  top: 1560,
                  width: 600,
                  height: 96,
                  fontSize: 32,
                  fontWeight: 500,
                }}
                transition={t(0.18)}
                type="button"
                variants={rise}
                onClick={() => {
                  setPhase("scanning");
                  setStatusMsg("Starting scan…");
                  runScanLoop();
                }}
              >
                My bottle is in — scan now
              </motion.button>
              <motion.button
                className="pointer-events-auto absolute rounded-full font-label text-ec-muted underline decoration-2 underline-offset-8 outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:text-ec-text"
                style={{
                  left: 340,
                  top: 1690,
                  width: 400,
                  height: 72,
                  fontSize: 30,
                  fontWeight: 500,
                }}
                transition={t(0.18)}
                type="button"
                variants={rise}
                onClick={() => router.push("/session")}
              >
                Back to my credits
              </motion.button>
            </>
          )}
          {phase === "scanning" && (
            <motion.p
              className="absolute inset-x-0 m-0 flex items-center justify-center font-label text-ec-warn-ink"
              role="status"
              style={{ top: 1580, gap: 14, fontSize: 32, fontWeight: 500 }}
              transition={t(0.18)}
              variants={rise}
            >
              <IconAlertTriangle
                aria-hidden
                className="text-ec-warn"
                size={36}
                stroke={2.2}
              />
              Please don&apos;t remove your bottle yet
            </motion.p>
          )}
        </main>
      </motion.div>
    </KioskStage>
  );
}

/** The bin, while the page waits for it to confirm (matrix E6-E10). Reads the
 *  bin's own status: "not responding" is never drawn as a 0% bin. */
function BinMeter({
  level,
  status,
}: {
  level: number | null;
  status: BinStatus;
}) {
  const words: Partial<Record<BinStatus, string>> = {
    no_echo: "Bin sensor not responding",
    no_reading: "Waiting for the bin sensor",
    out_of_range: "Bin sensor reading looks wrong",
    bad_calibration: "The bin needs calibrating",
  };
  const known = status === "ok" && level !== null;

  return (
    <div className="flex flex-col items-center" style={{ gap: 10 }}>
      <div
        aria-hidden
        className="relative overflow-hidden rounded-full bg-ec-step"
        style={{ width: 600, height: 26 }}
      >
        {known && (
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${
              level >= 95
                ? "bg-ec-danger"
                : level >= 80
                  ? "bg-ec-warn"
                  : "bg-ec-cta"
            }`}
            style={{ width: `${Math.min(100, Math.max(4, level))}%` }}
          />
        )}
      </div>
      <p
        className={`m-0 font-sans ${known ? "text-ec-muted" : "text-ec-warn-ink"}`}
        style={{ fontSize: 26 }}
      >
        {known ? (
          <>
            Bin <span className="font-mono">{Math.round(level)}%</span> full
          </>
        ) : (
          (words[status] ?? "Checking the bin…")
        )}
      </p>
    </div>
  );
}

/** Deposit layout: sheet crest and mascot boxes from
 *  `python brand/tools/place_mascot.py --crest 600 --scale 0.44` (as the hub). */
const DEPOSIT_CREST = 600;
const DEPOSIT_SCALE = 0.44;
const DEPOSIT_LAYOUT = {
  buer: { left: 560, top: 247, textSide: "left" },
  easterEgg: { left: 20, top: 221, textSide: "right" },
} as const;

export default function DepositPage() {
  return (
    <Suspense>
      <DepositContent />
    </Suspense>
  );
}
