"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { BatteryCharging, Clock, Plus, Recycle } from "lucide-react";

import { KioskHeader } from "@/components/kiosk/KioskHeader";
import { SlotRail, SlotRailSkeleton } from "@/components/kiosk/SlotRail";
import { usePorts } from "@/hooks/usePorts";
import { BinAlmostFullBanner } from "@/components/kiosk/BinAlmostFullBanner";
import { kioskApi, user, type Tariff } from "@/lib/api";

const KIOSK_ID = process.env.NEXT_PUBLIC_KIOSK_ID ?? "1";

const item = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

/**
 * Main page — `02-design-mandate.md` §4.7.2/§4.7.3, user-directed 2026-09-11.
 *
 * Replaces the old two-tile "Select Mode" screen. The shape the user asked for:
 * all four sockets visible along the bottom at all times, the credit balance
 * always on screen, and two actions — Add to Credits, and Charge Now.
 *
 * The interesting behaviour is Charge Now. It checks availability *before*
 * navigating, and when every slot is busy it does not fail — it explains, tells
 * the user when a slot is expected to free up, and offers banking credits
 * instead. Slots-full is the most likely real rejection at a four-port kiosk and
 * previously had no screen at all, which is a dead end (§4/§4.1 forbid those).
 */
export default function SessionPage() {
  const router = useRouter();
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

  const [credits, setCredits] = useState<number | null>(null);
  const [tariff, setTariff] = useState<Tariff | null>(null);
  const [slotsFullNotice, setSlotsFullNotice] = useState(false);

  const loadCredits = useCallback(async () => {
    try {
      const c = await user.credits();

      setCredits(c.credit_balance);
    } catch {
      setCredits(null);
    }
  }, []);

  useEffect(() => {
    void loadCredits();
    void (async () => {
      try {
        setTariff(await kioskApi.tariff());
      } catch {
        /* non-fatal — the page works without the conversion line */
      }
    })();
  }, [loadCredits]);

  // If a slot frees up while the full-slots notice is showing, retract it
  // rather than leaving stale information on screen contradicting the rail
  // directly below it.
  useEffect(() => {
    if (slotsFullNotice && availablePorts.length > 0) setSlotsFullNotice(false);
  }, [slotsFullNotice, availablePorts.length]);

  const hasCredits = (credits ?? 0) > 0;

  const handleChargeNow = () => {
    if (availablePorts.length === 0) {
      setSlotsFullNotice(true);

      return;
    }
    router.push("/session/charging");
  };

  const minutesAvailable =
    credits !== null && tariff ? credits * tariff.minutes_per_credit : null;

  const formatWait = (seconds: number) => {
    const m = Math.ceil(seconds / 60);

    if (m <= 1) return "in about a minute";
    if (m < 60) return `in about ${m} minutes`;
    const h = Math.floor(m / 60);

    return `in about ${h} hour${h > 1 ? "s" : ""}`;
  };

  return (
    <div className="flex flex-col flex-1" style={{ background: "#F6FBF7" }}>
      <KioskHeader showAccount />

      <motion.div
        animate="animate"
        className="flex-1 flex flex-col px-12 pt-8"
        initial="initial"
        style={{ gap: 22 }}
        transition={{ staggerChildren: 0.08 }}
      >
        {/* ── Balance — always visible, since both actions below are
                meaningless without it ─────────────────────────────────── */}
        <motion.div
          className="flex items-end justify-between"
          style={{
            background: "#FFFFFF",
            border: "2px solid #E5EFE8",
            borderRadius: 28,
            padding: "26px 32px",
          }}
          transition={{ duration: 0.3 }}
          variants={item}
        >
          <div>
            <p
              className="uppercase font-semibold"
              style={{
                color: "#4A6B58",
                fontSize: 19,
                letterSpacing: "0.16em",
              }}
            >
              Your credits
            </p>
            <p
              className="font-extrabold"
              style={{
                color: "#14231B",
                fontSize: 76,
                lineHeight: 1.05,
                fontVariantNumeric: "tabular-nums",
                marginTop: 4,
              }}
            >
              {credits === null ? "—" : credits}
            </p>
          </div>
          {minutesAvailable !== null && (
            <p
              style={{
                color: "#4A6B58",
                fontSize: 24,
                paddingBottom: 12,
                textAlign: "right",
              }}
            >
              worth{" "}
              <strong style={{ color: "#B45309" }}>
                {minutesAvailable} min
              </strong>
              <br />
              of charging
            </p>
          )}
        </motion.div>

        {/* ── Slots-full notice — a real state, not an error ───────────── */}
        {slotsFullNotice && (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: -8 }}
            role="status"
            style={{
              background: "#FFFBEB",
              border: "3px solid #FDE68A",
              borderRadius: 28,
              padding: "26px 32px",
            }}
          >
            <div className="flex items-start" style={{ gap: 18 }}>
              <span
                className="flex items-center justify-center rounded-full shrink-0"
                style={{ width: 72, height: 72, background: "#FDE68A" }}
              >
                <Clock color="#B45309" size={36} strokeWidth={2.5} />
              </span>
              <div>
                <p
                  className="font-extrabold"
                  style={{ color: "#14231B", fontSize: 36, lineHeight: 1.1 }}
                >
                  All slots are busy right now
                </p>
                <p
                  style={{
                    color: "#7C6114",
                    fontSize: 24,
                    marginTop: 8,
                    lineHeight: 1.45,
                  }}
                >
                  {soonestFreeSeconds !== null
                    ? `One should free up ${formatWait(soonestFreeSeconds)}. `
                    : ""}
                  You can still recycle a bottle now — your credits are saved
                  and you can charge as soon as a slot opens.
                </p>
              </div>
            </div>
          </motion.div>
        )}

        {/* ── The two actions ───────────────────────────────────────────
            flex-1 so the pair grows into the space between the balance card
            and the slot rail instead of leaving it dead. On a 1920px-tall
            display read from ~2m, a bigger primary target is strictly better
            than a smaller one floating above a void. */}
        <motion.div
          className="flex flex-col flex-1 justify-center"
          style={{ gap: 18 }}
          transition={{ duration: 0.3 }}
          variants={item}
        >
          <button
            className="w-full flex items-center text-left transition-transform active:scale-[0.98]"
            style={{
              background: "#DCFCE7",
              border: "3px solid #BBF7D0",
              borderRadius: 32,
              padding: "32px 30px",
              gap: 26,
              minHeight: 220,
            }}
            type="button"
            onClick={() => router.push("/session/deposit?mode=credit")}
          >
            <span
              className="flex items-center justify-center rounded-full shrink-0"
              style={{ width: 96, height: 96, background: "#BBF7D0" }}
            >
              <Plus color="#15803D" size={48} strokeWidth={3} />
            </span>
            <span className="flex-1">
              <span
                className="block font-extrabold"
                style={{ color: "#14231B", fontSize: 48, lineHeight: 1.05 }}
              >
                Add to Credits
              </span>
              <span
                className="block"
                style={{ color: "#3D5A49", fontSize: 24, marginTop: 6 }}
              >
                Drop in a bottle and bank the credits
              </span>
            </span>
            <Recycle color="#15803D" size={44} strokeWidth={2.5} />
          </button>

          <button
            className="w-full flex items-center text-left transition-transform active:scale-[0.98] disabled:opacity-55"
            disabled={!hasCredits}
            style={{
              background: hasCredits ? "#FFFBEB" : "#F3F4F6",
              border: `3px solid ${hasCredits ? "#FDE68A" : "#E5E7EB"}`,
              borderRadius: 32,
              padding: "32px 30px",
              gap: 26,
              minHeight: 220,
              cursor: hasCredits ? "pointer" : "not-allowed",
            }}
            type="button"
            onClick={handleChargeNow}
          >
            <span
              className="flex items-center justify-center rounded-full shrink-0"
              style={{
                width: 96,
                height: 96,
                background: hasCredits ? "#FDE68A" : "#E5E7EB",
              }}
            >
              <BatteryCharging
                color={hasCredits ? "#B45309" : "#9CA3AF"}
                size={48}
                strokeWidth={2.5}
              />
            </span>
            <span className="flex-1">
              <span
                className="block font-extrabold"
                style={{ color: "#14231B", fontSize: 48, lineHeight: 1.05 }}
              >
                Charge Now
              </span>
              <span
                className="block"
                style={{ color: "#7C6114", fontSize: 24, marginTop: 6 }}
              >
                {!hasCredits
                  ? "Recycle a bottle first to earn credits"
                  : availablePorts.length === 0
                    ? "All slots busy — tap to see when one frees up"
                    : `${availablePorts.length} slot${
                        availablePorts.length === 1 ? "" : "s"
                      } free — plug in and go`}
              </span>
            </span>
          </button>
        </motion.div>
      </motion.div>

      {/* Nearly-full warning sits directly above the rail, so it is in the
          same glance as the machine's other live state. It renders nothing
          unless the bin level is both known and actually high. */}
      <div className="px-12" style={{ marginBottom: 12 }}>
        <BinAlmostFullBanner
          almostFull={sensors.binAlmostFull}
          level={sensors.binLevel}
          status={sensors.binStatus}
        />
      </div>

      {/* ── The persistent four-socket rail, anchored at the bottom ────── */}
      {loading && ports.length === 0 ? (
        <SlotRailSkeleton />
      ) : (
        <SlotRail ports={ports} receivedAt={receivedAt} rejection={rejection} />
      )}
    </div>
  );
}
