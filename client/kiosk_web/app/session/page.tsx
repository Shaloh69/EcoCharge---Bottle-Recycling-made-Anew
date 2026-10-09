"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconAlertTriangle,
  IconClockHour4,
  IconPlugConnectedX,
  IconRecycle,
} from "@tabler/icons-react";

import { ChargeGlyph } from "@/components/kiosk/ChargeGlyph";
import { GuestNudge } from "@/components/kiosk/GuestNudge";
import { KioskStage } from "@/components/kiosk/KioskStage";
import { SheetBackdrop } from "@/components/kiosk/SheetBackdrop";
import { SlotRail, SlotRailSkeleton } from "@/components/kiosk/SlotRail";
import { VisitHeader } from "@/components/kiosk/VisitHeader";
import { useAiHealth } from "@/hooks/useAiHealth";
import { useMachineState, type Blocker } from "@/hooks/useMachineState";
import { usePorts } from "@/hooks/usePorts";
import {
  currentGuest,
  kioskApi,
  user,
  userStore,
  type GuestUser,
  type Tariff,
} from "@/lib/api";
import placement from "@/lib/brand/mascot-placement.json";
import { useMascot } from "@/lib/mascot";
import { playLine } from "@/lib/speech";
import { waitText } from "@/lib/wait";

const KIOSK_ID = process.env.NEXT_PUBLIC_KIOSK_ID ?? "1";

/**
 * The session hub - redone 2026-09-20 (brief 16 §5). References: deck pages
 * 15/27/35 (the hub's two category tiles), 31/41 (the credit readout) and
 * 16/28/36 (the station grid, as the four-slot rail).
 *
 * Kept from the 2026-09-11 rework (mandate §4.7.2-4.7.3): the balance always
 * on screen, the four slots always visible at the bottom, and "Charge now"
 * checking for a free slot BEFORE navigating - all four busy is the most
 * likely rejection at a four-port kiosk, so it gets a real answer with a wait
 * time, not an error.
 *
 * New in the redo: the machine's own state decides what can start
 * (hooks/useMachineState.ts, KIOSK-EVENTS.md A4-A7, C3, F3). A deposit that
 * could not be detected, scanned or counted is disabled up front, with the
 * reason in one warm sentence, instead of failing after the bottle is in.
 */

const CREST = 600;
/** From `python brand/tools/place_mascot.py --crest 600 --scale 0.44`. */
const LAYOUT = {
  buer: { left: 560, top: 247, textSide: "left" },
  easterEgg: { left: 20, top: 221, textSide: "right" },
} as const;
const SCALE = 0.44;

export default function SessionPage() {
  const router = useRouter();
  const mascot = useMascot();
  const reduce = useReducedMotion();
  const kioskId = parseInt(KIOSK_ID);
  const {
    ports,
    receivedAt,
    loading,
    availablePorts,
    soonestFreeSeconds,
    rejection,
    sensors,
  } = usePorts(kioskId);
  const ai = useAiHealth();
  const machine = useMachineState(sensors, ai);

  const [credits, setCredits] = useState<number | null>(null);
  const [tariff, setTariff] = useState<Tariff | null>(null);
  const [slotsFull, setSlotsFull] = useState(false);
  const [first, setFirst] = useState<string | null>(null);
  // A temporary guest account (prompt 19): the info band becomes the nudge.
  const [guest, setGuest] = useState<GuestUser | null>(null);

  const loadCredits = useCallback(async () => {
    try {
      setCredits((await user.credits()).credit_balance);
    } catch {
      setCredits(null);
    }
  }, []);

  useEffect(() => {
    setFirst(userStore.get()?.name?.trim().split(/\s+/)[0] ?? null);
    setGuest(currentGuest());
    void loadCredits();
    void (async () => {
      try {
        setTariff(await kioskApi.tariff());
      } catch {
        /* the page works without the conversion line */
      }
    })();
  }, [loadCredits]);

  // A slot freed while the notice was up: retract it rather than contradict
  // the rail right below it.
  useEffect(() => {
    if (slotsFull && availablePorts.length > 0) setSlotsFull(false);
  }, [slotsFull, availablePorts.length]);

  // "Please select an option." - said once per visit to this page, and only
  // once the mascot is settled so the voice matches the face (V4).
  const spoke = useRef(false);

  useEffect(() => {
    if (!mascot || spoke.current) return;
    spoke.current = true;
    playLine("choose", mascot === "easterEgg" ? "easterEgg" : "buer");
  }, [mascot]);

  const hasCredits = (credits ?? 0) > 0;
  const minutes =
    credits !== null && tariff ? credits * tariff.minutes_per_credit : null;

  const chargeNow = () => {
    if (availablePorts.length === 0) {
      setSlotsFull(true);

      return;
    }
    router.push("/session/charging");
  };

  const chargeBlocked: Blocker | null =
    machine.charge ??
    (!hasCredits && credits !== null
      ? { tone: "warn", text: "Recycle a bottle first to earn credits." }
      : null);
  const slotsNotice: Blocker | null = slotsFull
    ? {
        tone: "warn",
        text: `All four slots are busy.${
          soonestFreeSeconds !== null
            ? ` One should free up ${waitText(soonestFreeSeconds)}.`
            : ""
        } You can still add credits now and charge when one opens.`,
      }
    : null;
  // A device just refused on a port (matrix A11) outranks everything: the
  // person who plugged it in is standing here wondering why it stopped. It
  // lives in this band, not inside the rail, where it pushed the rail off
  // the bottom of the screen (measured: rail bottom at y 1959 of 1920).
  const refusedNotice: Blocker | null = rejection
    ? {
        tone: "warn",
        // Our own short sentence, not the server's string (which reads
        // "Your 1 credit(s) were refunded" and runs to four lines here).
        text: `Slot ${rejection.port} was switched off — it charges phones, power banks and laptops only.${
          rejection.refundedCredits > 0
            ? ` ${rejection.refundedCredits} ${rejection.refundedCredits === 1 ? "credit is" : "credits are"} back on your account.`
            : ""
        }`,
      }
    : null;
  const notice = refusedNotice ?? slotsNotice ?? machine.notice;

  const m = mascot ?? "buer";
  const lay = LAYOUT[m];
  const box = m === "buer" ? placement.default : placement.easterEgg;
  const textRight = lay.textSide === "right";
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

        <VisitHeader />

        <main className="pointer-events-none absolute inset-0">
          {/* The balance - the one number this page is about (B1) */}
          <motion.section
            aria-label="Your credits"
            className={`absolute ${textRight ? "text-right" : ""}`}
            style={{
              ...(textRight ? { right: 60 } : { left: 64 }),
              top: 178,
              width: 470,
            }}
            transition={t(0.18)}
            variants={rise}
          >
            <h1
              className="m-0 font-welcome text-ec-heading"
              style={{ fontSize: 76, fontWeight: 800, lineHeight: 1 }}
            >
              {first ? `Hi, ${first}!` : "Hi there!"}
            </h1>
            <p
              className="m-0 font-label text-ec-label"
              style={{ fontSize: 28, fontWeight: 500, marginTop: 22 }}
            >
              Your credits
            </p>
            <p
              className="m-0 font-welcome text-ec-heading tabular-nums"
              style={{ fontSize: 168, fontWeight: 800, lineHeight: 0.92 }}
            >
              {credits === null ? "—" : credits}
            </p>
            <p
              className="m-0 font-sans text-ec-ink"
              style={{ fontSize: 28, marginTop: 6 }}
            >
              {minutes !== null ? `= ${minutes} minutes of charging` : " "}
            </p>
          </motion.section>

          {/* The two actions - deliberately unequal (B6): adding credits is
              the primary thing a person comes here to do */}
          <motion.button
            aria-describedby="deposit-why"
            className="pointer-events-auto absolute flex flex-col justify-between rounded-[40px] bg-ec-cta text-left text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.98] active:bg-ec-cta-pressed disabled:bg-ec-step disabled:text-ec-muted"
            disabled={Boolean(machine.deposit)}
            style={{
              left: 60,
              top: 660,
              width: 500,
              height: 500,
              padding: "40px 40px 38px",
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={() => router.push("/session/deposit?mode=credit")}
          >
            <span
              aria-hidden
              className="flex items-center justify-center rounded-full bg-ec-on-cta/15"
              style={{ width: 132, height: 132 }}
            >
              <IconRecycle size={84} stroke={2.2} />
            </span>
            <span>
              <span
                className="block font-label"
                style={{ fontSize: 50, fontWeight: 600, lineHeight: 1.05 }}
              >
                Add to credits
              </span>
              <span
                className="block font-sans"
                id="deposit-why"
                style={{ fontSize: 26, lineHeight: 1.35, marginTop: 12 }}
              >
                {machine.deposit
                  ? machine.deposit.text
                  : "Drop in a bottle — bigger bottles earn more."}
              </span>
            </span>
          </motion.button>

          <motion.button
            aria-describedby="charge-why"
            className="pointer-events-auto absolute flex flex-col justify-between rounded-[40px] bg-ec-panel text-left text-ec-text outline-none inset-ring-4 inset-ring-ec-step-ring transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.98] disabled:bg-ec-sheet disabled:text-ec-muted"
            disabled={Boolean(chargeBlocked)}
            style={{
              left: 580,
              top: 660,
              width: 440,
              height: 500,
              padding: "40px 36px 38px",
            }}
            transition={t(0.18)}
            type="button"
            variants={rise}
            onClick={chargeNow}
          >
            <span
              aria-hidden
              className={`flex items-center justify-center rounded-full bg-ec-step ${
                chargeBlocked ? "text-ec-muted" : "text-ec-icon-charge"
              }`}
              style={{ width: 132, height: 132 }}
            >
              <ChargeGlyph size={92} />
            </span>
            <span>
              <span
                className="block font-label"
                style={{ fontSize: 50, fontWeight: 600, lineHeight: 1.05 }}
              >
                Charge now
              </span>
              <span
                className="block font-sans"
                id="charge-why"
                style={{ fontSize: 26, lineHeight: 1.35, marginTop: 12 }}
              >
                {chargeBlocked
                  ? chargeBlocked.text
                  : availablePorts.length === 0
                    ? "All slots are busy — tap to see when one frees up."
                    : `${availablePorts.length} of ${ports.length || 4} slots free — plug in and go.`}
              </span>
            </span>
          </motion.button>

          {/* The info band: the machine's notice when there is one, else what
              a bottle earns */}
          <motion.div
            className="absolute"
            style={{ left: 60, top: 1196, width: 960, height: 300 }}
            transition={t(0.18)}
            variants={rise}
          >
            {/* A machine notice still outranks the guest nudge: it says why
                something on this screen cannot be used right now. */}
            {!notice && guest ? (
              <GuestNudge
                guestNumber={guest.guest_number}
                variant="band"
                onSave={() => router.push("/auth?save=1")}
              />
            ) : notice ? (
              <div
                className={`flex h-full items-center rounded-[36px] ${
                  notice.tone === "fault"
                    ? "bg-ec-danger-surface text-ec-danger"
                    : "bg-ec-warn-surface text-ec-warn-ink"
                }`}
                role={notice.tone === "fault" ? "alert" : "status"}
                style={{ padding: "0 40px", gap: 28 }}
              >
                {refusedNotice ? (
                  <IconPlugConnectedX
                    aria-hidden
                    className="shrink-0"
                    size={72}
                    stroke={2.2}
                  />
                ) : slotsNotice ? (
                  <IconClockHour4
                    aria-hidden
                    className="shrink-0"
                    size={72}
                    stroke={2.2}
                  />
                ) : (
                  <IconAlertTriangle
                    aria-hidden
                    className="shrink-0"
                    size={72}
                    stroke={2.2}
                  />
                )}
                <p
                  className="m-0 font-label"
                  style={{
                    fontSize: refusedNotice ? 28 : 34,
                    fontWeight: 500,
                    lineHeight: 1.3,
                  }}
                >
                  {notice.text}
                </p>
              </div>
            ) : (
              <div
                className="flex h-full flex-col justify-center rounded-[36px] bg-ec-step"
                style={{ padding: "0 40px" }}
              >
                <p
                  className="m-0 font-label text-ec-label"
                  style={{ fontSize: 30, fontWeight: 600 }}
                >
                  What a bottle earns
                </p>
                {/* Six rows, two per category (thesis Table 2.3): Small /
                    Medium / Large as columns, the way the table reads. */}
                <div
                  className="grid"
                  style={{
                    // Two rows must fit the 300 px band: tighter when six.
                    gap: (tariff?.tiers.length ?? 0) > 3 ? 12 : 16,
                    marginTop: (tariff?.tiers.length ?? 0) > 3 ? 12 : 18,
                    gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, tariff?.tiers.length ?? 3))}, minmax(0, 1fr))`,
                    gridAutoFlow: (tariff?.tiers.length ?? 0) === 6 ? "column" : "row",
                    gridTemplateRows: (tariff?.tiers.length ?? 0) === 6 ? "repeat(2, auto)" : undefined,
                  }}
                >
                  {(tariff?.tiers ?? []).map((tier, i) => (
                    <div
                      key={`${tier.label}-${tier.min_ml ?? i}`}
                      className="flex flex-1 flex-col items-center rounded-3xl bg-ec-panel"
                      style={{
                        padding:
                          (tariff?.tiers.length ?? 0) > 3 ? "10px 8px" : "16px 8px",
                      }}
                    >
                      <span
                        className="whitespace-nowrap font-label text-ec-heading tabular-nums"
                        style={{
                          fontSize: (tariff?.tiers.length ?? 0) > 3 ? 32 : 36,
                          fontWeight: 600,
                        }}
                      >
                        {tier.credits}{" "}
                        {tier.credits === 1 ? "credit" : "credits"}
                      </span>
                      <span
                        className="whitespace-nowrap font-sans text-ec-muted"
                        style={{ fontSize: 22 }}
                      >
                        {tier.size_label ??
                          (tier.max_ml
                            ? `up to ${tier.max_ml} ml`
                            : "anything bigger")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>

          {/* The four slots, always at the bottom (mandate §4.7.2) */}
          <motion.div
            className="pointer-events-auto absolute"
            style={{ left: 60, width: 960, top: 1560 }}
            transition={t(0.18)}
            variants={rise}
          >
            {loading && ports.length === 0 ? (
              <SlotRailSkeleton />
            ) : (
              <SlotRail ports={ports} receivedAt={receivedAt} />
            )}
          </motion.div>
        </main>
      </motion.div>
    </KioskStage>
  );
}
