"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconArrowLeft,
  IconMinus,
  IconPlus,
  IconPlugConnected,
} from "@tabler/icons-react";

import { ChargeGlyph } from "@/components/kiosk/ChargeGlyph";
import { KioskStage } from "@/components/kiosk/KioskStage";
import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { SlotRail } from "@/components/kiosk/SlotRail";
import { VisitHeader } from "@/components/kiosk/VisitHeader";
import { useAiHealth } from "@/hooks/useAiHealth";
import { useMachineState } from "@/hooks/useMachineState";
import { usePorts } from "@/hooks/usePorts";
import { charging, kioskApi, leaveToStart, user, type Tariff } from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { waitText } from "@/lib/wait";

/**
 * /session/charging - pick a slot, pick how long, plug in. Redone 2026-09-20
 * (brief 16 §5). Reference: deck p.16/28/36 - the station grid over a green
 * "time credit" card, with a persistent Back / "You selected" / Confirm bar.
 * The deck draws six stations; the hardware has four, so the rail wins
 * (02-design-mandate.md §4.6).
 *
 * Three things the old page got wrong:
 *  - **Back went to `/session/result`**, a screen the person may never have
 *    seen (KIOSK-EVENTS.md, found 2026-09-20). It goes to the hub now.
 *  - **It always spent exactly 1 credit**, with no way to buy longer, and the
 *    only way to know what that bought was the receipt afterwards.
 *  - **A refusal was inline red text** on a page that then sat there. Now
 *    every refusal is a K1 outcome with a countdown (matrix F8).
 *
 * The chooser is clamped to what the server will actually honour:
 * `calcDurationSeconds` caps a session at `max_charging_seconds`, so credits
 * beyond the cap would be SPENT and buy nothing. `maxSpend` stops there and
 * the card says why.
 */

const KIOSK_ID = parseInt(process.env.NEXT_PUBLIC_KIOSK_ID ?? "1");

const CREST = 600;
/** Same placement as the hub (same crest and scale; place_mascot.py). */
const LAYOUT = {
  buer: { left: 560, top: 247, textSide: "left" },
  easterEgg: { left: 20, top: 221, textSide: "right" },
} as const;
const SCALE = 0.44;

/** What each slot physically is, printed on its tile. */
const PORT_TYPES: Record<number, string> = {
  1: "USB-A",
  2: "USB-C",
  3: "USB-A",
  4: "USB-C",
};

type Refusal = {
  tone: "warn" | "fault";
  title: string;
  sentence: string;
  actionLabel: string;
  /** Stay on the page and try again, or leave. */
  stay: boolean;
};

/** Spend steps in credits (= minutes since 2026-10-01). */
const SPEND_LADDER = [0.5, 1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60];

export default function ChargingPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const {
    ports,
    receivedAt,
    availablePorts,
    soonestFreeSeconds,
    rejection,
    sensors,
  } = usePorts(KIOSK_ID);
  const ai = useAiHealth();
  const machine = useMachineState(sensors, ai);

  const [balance, setBalance] = useState<number | null>(null);
  const [tariff, setTariff] = useState<Tariff | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [spend, setSpend] = useState(1);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  useEffect(() => {
    void (async () => {
      const [c, t] = await Promise.allSettled([
        user.credits(),
        kioskApi.tariff(),
      ]);

      if (c.status === "fulfilled") setBalance(c.value.credit_balance);
      if (t.status === "fulfilled") setTariff(t.value);
    })();
  }, []);

  // A slot taken while the person was still deciding: drop the choice rather
  // than let them confirm a port the server would refuse with a 409.
  useEffect(() => {
    if (selected == null || ports.length === 0) return;
    if (!ports.some((p) => p.port === selected && p.available))
      setSelected(null);
  }, [ports, selected]);

  const perCredit = tariff?.minutes_per_credit ?? null;
  const capMinutes = tariff
    ? Math.floor(tariff.max_charging_seconds / 60)
    : null;
  // Credits past this point are spent and buy nothing (calcDurationSeconds).
  // Half-point steps: a 190 mL bottle earns 0.5 (thesis Table 2.3).
  const floorHalf = (x: number) => Math.floor(x * 2) / 2;
  const maxSpend = Math.max(
    0.5,
    Math.min(
      floorHalf(balance ?? 1),
      perCredit && capMinutes
        ? Math.ceil(capMinutes / perCredit)
        : floorHalf(balance ?? 1),
    ),
  );
  // Since 2026-10-01 a credit is one minute, so stepping by one would take 60
  // taps to reach an hour. The buttons walk this ladder instead, and the
  // person's whole balance is always the last stop.
  const options = [
    ...SPEND_LADDER.filter((v) => v < maxSpend),
    maxSpend,
  ];
  const minutes =
    perCredit === null
      ? null
      : capMinutes === null
        ? spend * perCredit
        : Math.min(spend * perCredit, capMinutes);
  const atCap =
    minutes !== null && capMinutes !== null && minutes >= capMinutes;

  useEffect(() => {
    setSpend((s) => Math.min(Math.max(0.5, s), maxSpend));
  }, [maxSpend]);

  const confirm = useCallback(async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const result = await charging.start(KIOSK_ID, selected, spend);

      sessionStorage.setItem(
        "chargingSession",
        JSON.stringify(result.charging_session),
      );
      router.push(`/receipt/charge?station=${selected}`);

      return;
    } catch (e) {
      const msg = (e as Error)?.message ?? "";

      // The two refusals the server actually sends (routes/charging.ts):
      // 409 "port already in use", 400 "insufficient credits". Anything else
      // is the machine's problem, so it reads as a fault and goes home.
      if (msg.includes("in use")) {
        setSelected(null);
        setRefusal({
          tone: "warn",
          title: "Someone took that slot",
          sentence:
            "It was free a moment ago. Pick another one — your credits are untouched.",
          actionLabel: "Pick another slot",
          stay: true,
        });
      } else if (msg.includes("credits")) {
        setRefusal({
          tone: "warn",
          title: "Not enough credits",
          sentence:
            "That is more than you have. Choose a shorter charge, or recycle another bottle.",
          actionLabel: "Choose again",
          stay: true,
        });
      } else {
        setRefusal({
          tone: "fault",
          title: "I can't reach the server",
          sentence:
            "Nothing was charged and your credits are safe on your account.",
          actionLabel: "Back to the start",
          stay: false,
        });
      }
      setBusy(false);
    }
  }, [busy, router, selected, spend]);

  // K4: the machine lost the ports mid-flow (A5 link down, F3 no telemetry).
  // Confirming would queue a command nothing can act on.
  const blocked = machine.charge;

  if (blocked && blocked.tone === "fault") {
    return (
      <OutcomeScreen
        action={{
          label: "Back to the start",
          onPress: () => void leaveToStart(),
        }}
        onTimeout={() => void leaveToStart()}
        seconds={10}
        sentence={blocked.text}
        timeoutLabel="Back to the start in"
        title="The slots are off right now"
        tone="fault"
      />
    );
  }

  if (refusal) {
    return (
      <OutcomeScreen
        action={{
          label: refusal.actionLabel,
          onPress: () => {
            if (!refusal.stay) {
              void leaveToStart();

              return;
            }
            // The refusal may have been about a stale balance; re-read it
            // rather than let the same tap fail the same way.
            void user
              .credits()
              .then((c) => setBalance(c.credit_balance))
              .catch(() => undefined);
            setRefusal(null);
          },
        }}
        onTimeout={() =>
          refusal.stay ? router.push("/session") : void leaveToStart()
        }
        seconds={refusal.stay ? 15 : 10}
        sentence={refusal.sentence}
        timeoutLabel={
          refusal.stay ? "Back to your credits in" : "Back to the start in"
        }
        title={refusal.title}
        tone={refusal.tone}
      />
    );
  }

  const m = mascot ?? "buer";
  const lay = LAYOUT[m];
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const textRight = lay.textSide === "right";
  const t = (d: number) => ({ duration: reduce ? 0 : d });
  const rise = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } };
  const step = (by: 1 | -1) =>
    setSpend((s) => {
      const at = options.findIndex((v) => v >= s);
      const i = at === -1 ? options.length - 1 : at;
      // Off the ladder (e.g. a balance of 7.5 shrank under it): snap first.
      const next = options[i] !== s && by === -1 ? i - 1 : i + by;
      return options[Math.min(options.length - 1, Math.max(0, next))];
    });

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
                    m === "buer"
                      ? "Buer, the EcoCharge mascot, holding out a hand"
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

        <VisitHeader />

        <main className="pointer-events-none absolute inset-0">
          <motion.div
            className={`absolute ${textRight ? "text-right" : ""}`}
            style={{
              ...(textRight ? { right: 60 } : { left: 64 }),
              top: 190,
              width: 470,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <h1
              className="m-0 font-welcome text-ec-heading"
              style={{ fontSize: 88, fontWeight: 800, lineHeight: 1 }}
            >
              Charge your phone
            </h1>
            <p
              className="m-0 font-sans text-ec-ink"
              style={{ fontSize: 30, lineHeight: 1.35, marginTop: 20 }}
            >
              Pick how long, then pick a free slot.
            </p>
            <p
              className="m-0 font-label text-ec-label"
              style={{ fontSize: 26, fontWeight: 500, marginTop: 26 }}
            >
              You have{" "}
              <span className="font-mono text-ec-heading">
                {balance === null ? "—" : balance}
              </span>{" "}
              {balance === 1 ? "credit" : "credits"}
            </p>
          </motion.div>

          {/* How long (deck's "time credit" card): the number a person is
              actually buying is the minutes, so that is what is set large */}
          <motion.section
            aria-label="How long to charge"
            className="absolute flex items-center justify-between rounded-[40px] bg-ec-cta text-ec-on-cta"
            style={{
              left: 60,
              top: 700,
              width: 960,
              padding: "34px 44px",
              gap: 28,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <button
              aria-label="Less time"
              className="pointer-events-auto flex shrink-0 items-center justify-center rounded-full bg-ec-on-cta/15 outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-on-cta active:scale-95 disabled:opacity-40"
              disabled={spend <= options[0]}
              style={{ width: 104, height: 104 }}
              type="button"
              onClick={() => step(-1)}
            >
              <IconMinus size={56} stroke={2.6} />
            </button>

            <div className="min-w-0 text-center">
              <p
                className="m-0 font-welcome tabular-nums"
                style={{ fontSize: 108, fontWeight: 800, lineHeight: 1 }}
              >
                {minutes === null ? "—" : `${minutes} min`}
              </p>
              <p
                className="m-0 font-sans"
                style={{ fontSize: 26, marginTop: 10 }}
              >
                {balance !== null && balance < spend
                  ? "Recycle a bottle first — you have no credits yet"
                  : atCap
                    ? `The longest one charge can run — ${spend} ${spend === 1 ? "credit" : "credits"}`
                    : `${spend} ${spend === 1 ? "credit" : "credits"} of your balance`}
              </p>
            </div>

            <button
              aria-label="More time"
              className="pointer-events-auto flex shrink-0 items-center justify-center rounded-full bg-ec-on-cta/15 outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-on-cta active:scale-95 disabled:opacity-40"
              disabled={spend >= maxSpend}
              style={{ width: 104, height: 104 }}
              type="button"
              onClick={() => step(1)}
            >
              <IconPlus size={56} stroke={2.6} />
            </button>
          </motion.section>

          {/* The slots, live (SlotRail's inline variant: each tile also says
              how long a busy one has been running and which frees up first) */}
          {/* No aria-label here: SlotRail renders its own "Charging slots"
              section, and two nested landmarks of the same name is noise. */}
          <motion.section
            className="pointer-events-auto absolute"
            style={{ left: 60, top: 1010, width: 960 }}
            transition={t(0.18)}
            variants={rise}
          >
            <SlotRail
              portTypes={PORT_TYPES}
              ports={ports}
              receivedAt={receivedAt}
              rejection={rejection}
              selected={selected}
              variant="inline"
              onSelect={setSelected}
            />
          </motion.section>

          {/* The two things people ask at the slots, before they ask them:
              what may be plugged in (the load policy, enforced in
              loadMeteringService) and whether charging survives the visit
              ending — it does; the port runs on its own timer.
              Hidden while a refusal banner is up: that banner says the same
              rule about a specific slot, and the two together left 17 px
              between the rail and this panel. */}
          {!rejection && (
            <motion.aside
              className="absolute flex items-center rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
              style={{
                left: 60,
                top: 1404,
                width: 960,
                padding: "26px 34px",
                gap: 26,
              }}
              transition={t(0.18)}
              variants={rise}
            >
              <span
                aria-hidden
                className="flex shrink-0 items-center justify-center rounded-full bg-ec-step text-ec-icon-charge"
                style={{ width: 96, height: 96 }}
              >
                <IconPlugConnected size={54} stroke={2.2} />
              </span>
              <span
                className="min-w-0 font-sans text-ec-ink"
                style={{ fontSize: 26 }}
              >
                <span
                  className="block font-label text-ec-text"
                  style={{ fontSize: 30, fontWeight: 600 }}
                >
                  Phones, power banks and laptops only
                </span>
                <span
                  className="block"
                  style={{ marginTop: 8, lineHeight: 1.35 }}
                >
                  Your phone keeps charging after you tap Done — the slot runs
                  on its own timer.
                </span>
              </span>
            </motion.aside>
          )}

          {/* The deck's persistent bar, in our tokens */}
          <motion.div
            className="pointer-events-auto absolute flex items-center rounded-[44px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
            style={{
              left: 60,
              top: 1690,
              width: 960,
              height: 152,
              padding: "0 28px",
              gap: 24,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <button
              className="flex shrink-0 items-center rounded-full font-label text-ec-muted outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:text-ec-text"
              style={{ height: 96, padding: "0 26px", gap: 12, fontSize: 30 }}
              type="button"
              onClick={() => router.push("/session")}
            >
              <IconArrowLeft aria-hidden size={34} stroke={2.2} />
              Back
            </button>

            <p
              className="m-0 flex-1 text-center font-sans text-ec-ink"
              style={{ fontSize: 28 }}
            >
              {selected ? (
                <>
                  Slot{" "}
                  <span className="font-mono text-ec-heading">{selected}</span>{" "}
                  for{" "}
                  <span className="font-mono text-ec-heading">
                    {minutes ?? "—"}
                  </span>{" "}
                  min
                </>
              ) : ports.length === 0 ? (
                "Waiting for the machine to report its slots…"
              ) : availablePorts.length === 0 ? (
                `Every slot is busy — one frees up ${waitText(soonestFreeSeconds)}`
              ) : (
                "Tap a free slot above"
              )}
            </p>

            <button
              className="flex shrink-0 items-center justify-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed disabled:bg-ec-step disabled:text-ec-muted"
              disabled={
                !selected || busy || balance === null || balance < spend
              }
              style={{ height: 96, padding: "0 40px", gap: 14, fontSize: 32 }}
              type="button"
              onClick={() => void confirm()}
            >
              {busy ? (
                <>
                  <ChargeGlyph size={40} />
                  Starting…
                </>
              ) : (
                <>
                  <IconPlugConnected aria-hidden size={40} stroke={2.2} />
                  Start charging
                </>
              )}
            </button>
          </motion.div>
        </main>
      </motion.div>
    </KioskStage>
  );
}
