"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import {
  IconAlertTriangle,
  IconBackspace,
  IconChevronLeft,
  IconChevronRight,
  IconLogin2,
  IconRefresh,
  IconUserPlus,
} from "@tabler/icons-react";

import { KioskStage } from "@/components/kiosk/KioskStage";
import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { ApiError, beginGuestVisit, guestApi, leaveToStart } from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { holdReveal } from "@/lib/guestReveal";
import { useMascot } from "@/lib/mascot";

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1");

/**
 * Kiosk /guest - sign in with a guest number and PIN, or get a new one
 * (prompt 19, user 2026-10-03). Every guest is their OWN temporary account;
 * "No PIN code yet?" makes a NEW one for whoever presses it.
 *
 * Templates (docs/design-reference/REFERENCES.md):
 *  - guilhermerodz/input-otp (MIT): digits in rounded slots, the PIN grouped
 *    3·3 around a centre dot, the active slot ringed with a blinking caret;
 *  - hodgef/react-simple-keyboard's numeric layout (MIT): a 3x4 tray of equal
 *    keys, 0 between two function keys at the bottom.
 * The PIN shows dots, not digits: this is a public screen.
 *
 * Events (KIOSK-EVENTS.md H1-H4): H1 no match - the PIN slots shake and clear,
 * the number stays; H2 locked - the pad gives way to a warn panel with a
 * K1 countdown home, and "No PIN code yet?" stays available; H3 the server
 * is unreachable, and H4 too many new accounts - outcome screens with K1
 * countdowns. F5: two minutes untouched ends nothing (no visit yet) and the
 * idle timer takes the screen home.
 */

const CREST = 640;
const SCALE = 0.4;
/** `python brand/tools/place_mascot.py --scale 0.40 --crest 640` (Buer: hand 19 px clear). */
const LAYOUT = {
  buer: { left: 560, top: 311, textSide: "left" },
  easterEgg: { left: 20, top: 307, textSide: "right" },
} as const;

const NUMBER_LEN = 5;
const PIN_LEN = 6;
const LOCK_RETURN_S = 15;

type Field = "number" | "pin";
type Failure =
  | { kind: "locked"; minutes: number }
  | { kind: "server" }
  | { kind: "busy" };

export default function GuestPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const shake = useAnimationControls();

  const [number, setNumber] = useState("");
  const [pin, setPin] = useState("");
  const [field, setField] = useState<Field>("number");
  const [busy, setBusy] = useState<"signin" | "create" | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [lockLeft, setLockLeft] = useState(LOCK_RETURN_S);

  const ready = number.length === NUMBER_LEN && pin.length === PIN_LEN;

  const press = useCallback(
    (key: string) => {
      setMismatch(false);
      if (key === "clear") {
        if (field === "pin") setPin("");
        else setNumber("");

        return;
      }
      if (key === "back") {
        if (field === "pin" && pin.length === 0) {
          setField("number");
          setNumber((n) => n.slice(0, -1));
        } else if (field === "pin") setPin((p) => p.slice(0, -1));
        else setNumber((n) => n.slice(0, -1));

        return;
      }
      if (field === "number") {
        if (number.length >= NUMBER_LEN) return;
        const next = number + key;

        setNumber(next);
        // A full number moves the person on to the PIN by itself.
        if (next.length === NUMBER_LEN) setField("pin");
      } else if (pin.length < PIN_LEN) setPin(pin + key);
    },
    [field, number, pin],
  );

  // A hardware keyboard works too (a technician, or a test), never required.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || failure) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [press, busy, failure]);

  const signIn = async () => {
    if (!ready || busy) return;
    setBusy("signin");
    try {
      beginGuestVisit(await guestApi.signIn(KIOSK_ID, number, pin));
      router.push("/session");
    } catch (err) {
      setBusy(null);
      if (err instanceof ApiError && err.status === 401) {
        // H1: one answer for unknown, wrong and expired - so is the screen's.
        setPin("");
        setField("pin");
        setMismatch(true);
        void shake.start(
          reduce
            ? {}
            : {
                x: [0, -18, 18, -12, 12, -6, 0],
                transition: { duration: 0.42 },
              },
        );
      } else if (err instanceof ApiError && err.status === 429) {
        const secs = Number(err.body.retry_after_seconds) || 900;

        setPin("");
        setFailure({
          kind: "locked",
          minutes: Math.max(1, Math.ceil(secs / 60)),
        });
      } else {
        setFailure({ kind: "server" });
      }
    }
  };

  const createNew = async () => {
    if (busy) return;
    setBusy("create");
    try {
      const r = await guestApi.create(KIOSK_ID);

      holdReveal(r);
      beginGuestVisit(r);
      // Only the screenshot force switch travels (brief §3.4); the live
      // kiosk never carries it, so the next page rolls its own mascot.
      const forced = new URLSearchParams(window.location.search).get("mascot");

      router.push(
        forced
          ? `/guest/new?mascot=${encodeURIComponent(forced)}`
          : "/guest/new",
      );
    } catch (err) {
      setBusy(null);
      setFailure(
        err instanceof ApiError && err.status === 429
          ? { kind: "busy" }
          : { kind: "server" },
      );
    }
  };

  // H2's countdown home (K1): the pad is shut, so nothing here may wait forever.
  useEffect(() => {
    if (failure?.kind !== "locked") return;
    const started = Date.now();
    const id = setInterval(() => {
      const left = Math.max(
        0,
        LOCK_RETURN_S - Math.floor((Date.now() - started) / 1000),
      );

      setLockLeft(left);
      if (left === 0) {
        clearInterval(id);
        void leaveToStart();
      }
    }, 250);

    return () => clearInterval(id);
  }, [failure]);

  if (failure?.kind === "server") {
    return (
      <OutcomeScreen
        action={{
          label: "Try again",
          icon: <IconRefresh aria-hidden size={40} stroke={2.2} />,
          onPress: () => {
            setFailure(null);
          },
        }}
        seconds={10}
        sentence="I can't reach the EcoCharge server right now. It's not you — please try again in a moment."
        timeoutLabel="Back to the start in"
        title="Connection trouble"
        tone="fault"
        onTimeout={() => void leaveToStart()}
      />
    );
  }
  if (failure?.kind === "busy") {
    return (
      <OutcomeScreen
        action={{
          label: "Try again",
          icon: <IconRefresh aria-hidden size={40} stroke={2.2} />,
          onPress: () => setFailure(null),
        }}
        seconds={15}
        sentence="Lots of new guests right now — please wait a minute, then try again."
        timeoutLabel="Back to the start in"
        title="One moment, please"
        tone="warn"
        onTimeout={() => void leaveToStart()}
      />
    );
  }

  const m = mascot ?? "buer";
  const lay = LAYOUT[m];
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const right = lay.textSide === "right";
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const locked = failure?.kind === "locked";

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
                hidden: { opacity: 0, y: 30 },
                shown: { opacity: 1, y: 0 },
              }}
            >
              {mascot && (
                <img
                  alt={
                    mascot === "buer"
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
          onClick={() => router.push("/auth")}
        >
          <IconChevronLeft aria-hidden size={34} stroke={2.2} />
          Back
        </motion.button>

        <main>
          <motion.h1
            className={`absolute m-0 font-welcome text-ec-heading ${right ? "text-right" : ""}`}
            style={{
              ...(right ? { right: 64 } : { left: 64 }),
              top: 168,
              fontSize: 104,
              fontWeight: 800,
              lineHeight: 0.95,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            Guest <br />
            sign-in
          </motion.h1>

          {/* The way in for every first-timer: big, filled, never a link. */}
          <motion.button
            className="absolute flex items-center rounded-[36px] bg-ec-cta text-left text-ec-on-cta shadow-[var(--shadow-soft)] outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.98] active:bg-ec-cta-pressed disabled:opacity-70"
            disabled={busy !== null}
            style={{
              ...(right ? { right: 60 } : { left: 60 }),
              top: 392,
              width: 500,
              height: 176,
              padding: "0 28px",
              gap: 22,
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={() => void createNew()}
          >
            <span
              aria-hidden
              className="flex shrink-0 items-center justify-center rounded-full bg-ec-on-cta/15"
              style={{ width: 92, height: 92 }}
            >
              <IconUserPlus size={54} stroke={2.2} />
            </span>
            <span className="flex flex-1 flex-col">
              <span
                className="font-label"
                style={{ fontSize: 38, fontWeight: 600, lineHeight: 1.1 }}
              >
                No PIN code yet?
              </span>
              <span
                className="flex items-center font-label"
                style={{ fontSize: 34, fontWeight: 500, marginTop: 6, gap: 4 }}
              >
                {busy === "create" ? "Making yours…" : "Click here"}
                {busy !== "create" && (
                  <IconChevronRight aria-hidden size={34} stroke={2.6} />
                )}
              </span>
            </span>
          </motion.button>

          {/* The two fields: input-otp's slots */}
          <motion.div
            className="absolute flex flex-col items-center"
            style={{ left: 0, width: 1080, top: 676 }}
            transition={t(0.18)}
            variants={rise}
          >
            <Slots
              active={!locked && field === "number"}
              label="Guest number"
              length={NUMBER_LEN}
              reduce={Boolean(reduce)}
              value={number}
              onSelect={() => !locked && setField("number")}
            />
            <motion.div animate={shake} style={{ marginTop: 26 }}>
              <Slots
                active={!locked && field === "pin"}
                group
                label="PIN"
                length={PIN_LEN}
                masked
                reduce={Boolean(reduce)}
                value={pin}
                disabled={number.length < NUMBER_LEN}
                onSelect={() =>
                  !locked && number.length === NUMBER_LEN && setField("pin")
                }
              />
            </motion.div>
            {/* Two regions, both always mounted (design review 2026-10-03):
                a polite hint, and an alert that only ever holds the error -
                an alert role added together with its text is not reliably
                announced. Room for two lines before the keypad. */}
            <div
              className="relative"
              style={{ width: 960, height: 80, marginTop: 14 }}
            >
              <p
                aria-live="polite"
                className={`absolute inset-x-0 top-0 m-0 text-center font-label text-ec-muted ${mismatch ? "invisible" : ""}`}
                role="status"
                style={{ fontSize: 28, fontWeight: 500, lineHeight: 1.3 }}
              >
                {locked
                  ? "Sign-in is paused for this number."
                  : field === "number"
                    ? "Type your 5-digit guest number."
                    : "Now your 6-digit PIN."}
              </p>
              <p
                className="absolute inset-x-0 top-0 m-0 text-center font-label text-ec-danger"
                role="alert"
                style={{ fontSize: 28, fontWeight: 500, lineHeight: 1.3 }}
              >
                {mismatch && !locked
                  ? "That number and PIN don't match. Check them and try again."
                  : ""}
              </p>
            </div>
          </motion.div>

          {/* The keypad (simple-keyboard numeric), or H2's panel in its place */}
          <motion.section
            aria-label={locked ? "Too many tries" : "Number pad"}
            className="absolute rounded-[36px] bg-ec-step"
            style={{
              left: 104,
              width: 872,
              top: 1180,
              height: 492,
              padding: 20,
            }}
            transition={t(0.2)}
            variants={rise}
          >
            {locked ? (
              <div
                className="flex h-full flex-col items-center justify-center text-center"
                role="alert"
                style={{ gap: 20, padding: "0 40px" }}
              >
                <IconAlertTriangle
                  aria-hidden
                  className="text-ec-warn"
                  size={84}
                  stroke={2.2}
                />
                <p
                  className="m-0 font-label text-ec-text"
                  style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.2 }}
                >
                  Too many tries
                </p>
                <p
                  className="m-0 font-sans text-ec-ink"
                  style={{ fontSize: 28, lineHeight: 1.4 }}
                >
                  For your safety, this number is resting for about{" "}
                  {failure.minutes}{" "}
                  {failure.minutes === 1 ? "minute" : "minutes"}. New here?
                  &ldquo;No PIN code yet?&rdquo; still works.
                </p>
                <p
                  className="m-0 flex items-center font-sans text-ec-muted"
                  style={{ fontSize: 26, gap: 12 }}
                >
                  <Ring left={lockLeft} total={LOCK_RETURN_S} />
                  Back to the start in{" "}
                  <span
                    className="font-label text-ec-heading tabular-nums"
                    style={{ fontWeight: 600 }}
                  >
                    {lockLeft} s
                  </span>
                </p>
              </div>
            ) : (
              <div className="grid h-full grid-cols-3" style={{ gap: 16 }}>
                {[
                  "1",
                  "2",
                  "3",
                  "4",
                  "5",
                  "6",
                  "7",
                  "8",
                  "9",
                  "clear",
                  "0",
                  "back",
                ].map((k) => (
                  <button
                    key={k}
                    aria-label={
                      k === "back" ? "Delete" : k === "clear" ? "Clear" : k
                    }
                    className={`flex items-center justify-center rounded-3xl font-label outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ec-heading active:scale-[0.95] active:bg-ec-sheet-band ${
                      k === "clear" || k === "back"
                        ? "bg-ec-sheet text-ec-label"
                        : "bg-ec-panel text-ec-heading shadow-[var(--shadow-soft)]"
                    }`}
                    disabled={busy !== null}
                    style={{
                      fontSize: k.length === 1 ? 52 : 30,
                      fontWeight: 600,
                    }}
                    type="button"
                    onClick={() => press(k)}
                  >
                    {k === "back" ? (
                      <IconBackspace aria-hidden size={46} stroke={2.2} />
                    ) : k === "clear" ? (
                      "Clear"
                    ) : (
                      k
                    )}
                  </button>
                ))}
              </div>
            )}
          </motion.section>

          <motion.button
            className="absolute flex items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed disabled:bg-ec-sheet-band disabled:text-ec-muted"
            disabled={!ready || busy !== null || locked}
            style={{
              left: 104,
              width: 872,
              top: 1704,
              height: 108,
              gap: 14,
              fontSize: 38,
              fontWeight: 500,
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={() => void signIn()}
          >
            <IconLogin2 aria-hidden size={42} stroke={2.2} />
            {busy === "signin" ? "Checking…" : "Sign in"}
          </motion.button>

          <motion.p
            className="absolute m-0 text-center font-sans text-ec-muted"
            style={{ left: 0, width: 1080, top: 1834, fontSize: 24 }}
            transition={t(0.18)}
            variants={rise}
          >
            A guest account unused for 30 days closes, and its credits are lost.
          </motion.p>
        </main>
      </motion.div>
    </KioskStage>
  );
}

/** One input-otp style field: a label over a row of slots. */
function Slots({
  label,
  length,
  value,
  active,
  masked = false,
  group = false,
  reduce,
  disabled = false,
  onSelect,
}: {
  label: string;
  length: number;
  value: string;
  active: boolean;
  masked?: boolean;
  /** Split in two around a dot, as input-otp groups a 6-digit code. */
  group?: boolean;
  reduce: boolean;
  /** Not yet reachable: the PIN waits for a whole number. */
  disabled?: boolean;
  onSelect: () => void;
}) {
  const half = Math.ceil(length / 2);

  return (
    <button
      aria-disabled={disabled || undefined}
      aria-label={`${label}: ${value.length} of ${length} digits entered`}
      className="flex flex-col items-center bg-transparent outline-none focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-8 focus-visible:outline-ec-heading"
      type="button"
      onClick={onSelect}
    >
      <span
        className={`font-label ${active ? "text-ec-heading" : "text-ec-label"}`}
        style={{ fontSize: 28, fontWeight: 600, marginBottom: 12 }}
      >
        {label}
      </span>
      <span className="flex items-center" style={{ gap: 14 }}>
        {Array.from({ length }, (_, i) => {
          const filled = i < value.length;
          const current =
            active &&
            i === Math.min(value.length, length - 1) &&
            value.length < length;

          return (
            <span key={i} className="flex items-center" style={{ gap: 14 }}>
              {group && i === half && (
                <span
                  aria-hidden
                  className="rounded-full bg-ec-muted"
                  style={{ width: 14, height: 14, margin: "0 8px" }}
                />
              )}
              <span
                className={`relative flex items-center justify-center rounded-3xl bg-ec-panel font-label tabular-nums text-ec-heading transition-shadow duration-150 ${
                  current
                    ? "ring-[5px] ring-ec-cta"
                    : filled
                      ? "ring-[3px] ring-ec-step-ring"
                      : "ring-2 ring-ec-line"
                }`}
                style={{
                  width: 104,
                  height: 122,
                  fontSize: masked ? 44 : 60,
                  fontWeight: 600,
                }}
              >
                {filled ? (masked ? "●" : value[i]) : null}
                {current && (
                  <motion.span
                    animate={reduce ? { opacity: 1 } : { opacity: [1, 0, 1] }}
                    aria-hidden
                    className="absolute bg-ec-heading"
                    style={{ width: 4, height: 54 }}
                    transition={
                      reduce ? undefined : { duration: 1.1, repeat: Infinity }
                    }
                  />
                )}
              </span>
            </span>
          );
        })}
      </span>
    </button>
  );
}

function Ring({ left, total }: { left: number; total: number }) {
  return (
    <svg aria-hidden height={40} viewBox="0 0 40 40" width={40}>
      <circle
        className="stroke-ec-sheet"
        cx={20}
        cy={20}
        fill="none"
        r={16}
        strokeWidth={5}
      />
      <circle
        className="stroke-ec-cta transition-[stroke-dashoffset] duration-300 ease-linear"
        cx={20}
        cy={20}
        fill="none"
        r={16}
        strokeDasharray={100.5}
        strokeDashoffset={100.5 * (1 - left / total)}
        strokeLinecap="round"
        strokeWidth={5}
        transform="rotate(-90 20 20)"
      />
    </svg>
  );
}
