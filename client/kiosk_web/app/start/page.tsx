"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, Info, Recycle, UserRound, Zap } from "lucide-react";

import { KioskHeader } from "@/components/kiosk/KioskHeader";
import { WaveDivider } from "@/components/kiosk/WaveDivider";
import {
  auth,
  kioskApi,
  session,
  token,
  userStore,
  type Tariff,
} from "@/lib/api";

const KIOSK_ID = process.env.NEXT_PUBLIC_KIOSK_ID ?? "1";

const item = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

/**
 * Start Now — the entry point, replacing login as the front door.
 * `02-design-mandate.md` §4.7.1, user-directed 2026-09-11.
 *
 * The point of this screen is that a first-time user should be able to
 * understand the machine *before* being asked who they are. Login used to be
 * the first wall; now it is an option behind this. Guest is the default path,
 * an account is an upgrade.
 *
 * Two things this screen must not lose from the old /auth page:
 *  - the §4.4 guest pooled-credit disclosure, which has to be visible BEFORE
 *    the guest choice is committed. "Start Now" *is* that choice, so the
 *    disclosure lives next to it here rather than on a later screen;
 *  - honest failure. The old guest handler navigated onward even when auth
 *    failed, landing the user in a hub whose every call 401'd. This one stays
 *    put and says so.
 *
 * The credit figures come from GET /api/kiosk/tariff, never hardcoded — an
 * admin can change them at runtime, and a stale copy on the one screen whose
 * job is explaining the deal would be worse than showing nothing.
 */
export default function StartPage() {
  const router = useRouter();
  const kioskId = parseInt(KIOSK_ID);

  const [tariff, setTariff] = useState<Tariff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Deliberately no live slot availability here: GET /:id/ports requires a
  // token and this screen renders before the user has chosen guest-or-account.
  // Loosening auth on an existing endpoint to decorate an entry screen is not a
  // trade worth making — the real availability is one tap away on /session.

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const t = await kioskApi.tariff();

        if (!cancelled) setTariff(t);
      } catch {
        // Non-fatal: the screen still works without the numbers, it just
        // explains the deal in words instead. Never block entry on this.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleStart = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await auth.guest(kioskId);

      token.set(data.access_token);
      session.set(String(data.session_id));
      userStore.set(data.user);
      router.push("/session");
    } catch {
      token.clear();
      setError(
        "Couldn't start a session. Please try again — if this keeps happening, the kiosk may be offline.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col flex-1" style={{ background: "#FFFFFF" }}>
      <KioskHeader />

      <motion.div
        animate="animate"
        className="flex flex-col flex-1"
        initial="initial"
        transition={{ staggerChildren: 0.08 }}
      >
        {/* ── Explanation band ───────────────────────────────────────────
            Fixed proportion of the display, like the attract screen's 62%.
            Sized to content it left ~600px of dead white below the tariff row
            at 1080x1920 — the "phone page stretched on a big display" failure
            this surface already had to fix once (§4.6 / the 600px shell cap). */}
        <div
          className="relative flex flex-col"
          style={{ background: "#0F7A3D", flex: "0 0 56%", paddingBottom: 0 }}
        >
          {/* flex-1 + justify-center on the CONTENT, not on the band: the wave
              divider is the band's last child and must stay pinned to its
              bottom edge. Centering the band's children as a group instead
              leaves a slab of green stranded below the wave. */}
          <div className="px-12 pt-10 relative z-10 flex-1 flex flex-col justify-center">
            <motion.h1
              className="font-extrabold"
              style={{
                color: "#FFFFFF",
                fontSize: 64,
                lineHeight: 1.04,
                letterSpacing: "-0.03em",
              }}
              transition={{ duration: 0.3 }}
              variants={item}
            >
              Turn a bottle into
              <br />
              charging time.
            </motion.h1>

            <motion.p
              style={{
                color: "rgba(255,255,255,0.86)",
                fontSize: 26,
                lineHeight: 1.5,
                marginTop: 18,
                maxWidth: 820,
              }}
              transition={{ duration: 0.3 }}
              variants={item}
            >
              Drop in a clean plastic bottle. The machine checks it, gives you
              credits, and those credits charge your phone at one of the slots
              below.
            </motion.p>

            <motion.div
              className="flex items-center"
              style={{ gap: 18, marginTop: 26, marginBottom: 30 }}
              transition={{ duration: 0.3 }}
              variants={item}
            >
              <Image
                alt=""
                aria-hidden="true"
                height={190}
                src="/mascot/attract-hero.png"
                style={{ height: "auto", width: "auto", maxHeight: 190 }}
                width={150}
              />

              <div className="flex flex-col" style={{ gap: 12 }}>
                {[
                  { n: "1", label: "Drop your bottle in", icon: Recycle },
                  { n: "2", label: "Earn credits automatically", icon: null },
                  { n: "3", label: "Plug in and charge", icon: Zap },
                ].map((s) => (
                  <div
                    key={s.n}
                    className="flex items-center"
                    style={{ gap: 14 }}
                  >
                    <span
                      className="flex items-center justify-center rounded-full font-extrabold shrink-0"
                      style={{
                        width: 44,
                        height: 44,
                        background: "rgba(255,255,255,0.18)",
                        border: "2px solid rgba(255,255,255,0.32)",
                        color: "#FFFFFF",
                        fontSize: 21,
                      }}
                    >
                      {s.n}
                    </span>
                    <span
                      style={{
                        color: "#FFFFFF",
                        fontSize: 27,
                        fontWeight: 600,
                      }}
                    >
                      {s.label}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>

          <div style={{ position: "relative", zIndex: 10, marginBottom: -1 }}>
            <WaveDivider color="#FFFFFF" />
          </div>
        </div>

        {/* ── What it's worth ──────────────────────────────────────────── */}
        {/* justify-center so any leftover height is shared above and below the
            tariff row rather than dumped underneath it as one dead band. */}
        <div
          className="px-12 pt-6 flex-1 flex flex-col justify-center"
          style={{ gap: 20 }}
        >
          {tariff && (
            <motion.div transition={{ duration: 0.3 }} variants={item}>
              <p
                className="uppercase font-semibold"
                style={{
                  color: "#4A6B58",
                  fontSize: 19,
                  letterSpacing: "0.16em",
                  marginBottom: 12,
                }}
              >
                What a bottle is worth
              </p>
              <div className="flex" style={{ gap: 14 }}>
                {tariff.tiers.map((t) => (
                  <div
                    key={t.label}
                    className="flex-1 flex flex-col items-center"
                    style={{
                      background: "#F6FBF7",
                      border: "2px solid #D6E7DC",
                      borderRadius: 18,
                      padding: "16px 10px",
                      gap: 2,
                    }}
                  >
                    <span
                      style={{
                        color: "#4A6B58",
                        fontSize: 20,
                        fontWeight: 600,
                      }}
                    >
                      {t.label}
                    </span>
                    <span style={{ color: "#7C9587", fontSize: 18 }}>
                      {t.max_ml === null
                        ? "larger bottles"
                        : `up to ${t.max_ml} ml`}
                    </span>
                    <span
                      className="font-extrabold"
                      style={{ color: "#0F7A3D", fontSize: 30, marginTop: 4 }}
                    >
                      {t.credits} {t.credits === 1 ? "credit" : "credits"}
                    </span>
                  </div>
                ))}
              </div>
              <p
                style={{
                  color: "#4A6B58",
                  fontSize: 22,
                  marginTop: 12,
                  textAlign: "center",
                }}
              >
                1 credit ={" "}
                <strong style={{ color: "#14231B" }}>
                  {tariff.minutes_per_credit} minutes
                </strong>{" "}
                of charging
                {tariff.load_limits_enforced && tariff.wh_per_credit
                  ? ` (or ${tariff.wh_per_credit} Wh - larger devices use credits faster)`
                  : ""}
                .
              </p>
              <p
                style={{
                  color: "#4A6B58",
                  fontSize: 20,
                  marginTop: 6,
                  textAlign: "center",
                }}
              >
                For phones, power banks and laptops
                {tariff.max_device_watts
                  ? ` (up to ${tariff.max_device_watts} W)`
                  : ""}
                .
              </p>
            </motion.div>
          )}
        </div>

        {/* ── Action band ──────────────────────────────────────────────── */}
        <motion.div
          className="px-12 pb-10 flex flex-col"
          style={{ gap: 14 }}
          transition={{ duration: 0.3 }}
          variants={item}
        >
          {/* §4.4: this disclosure must be readable BEFORE the guest choice is
              committed, and "Start Now" is that choice. */}
          <div
            className="flex items-start"
            style={{
              gap: 12,
              background: "#F6FBF7",
              border: "2px solid #D6E7DC",
              borderRadius: 16,
              padding: "14px 18px",
            }}
          >
            <Info className="shrink-0" color="#4A6B58" size={26} />
            <p style={{ color: "#4A6B58", fontSize: 20, lineHeight: 1.45 }}>
              Starting now uses a shared guest account. Guest credits go to a
              shared community balance and{" "}
              <strong style={{ color: "#14231B" }}>
                can&apos;t be moved to an account you register later
              </strong>
              . To keep credits for yourself, sign in first.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              style={{
                color: "#B91C1C",
                fontSize: 21,
                background: "#FEE2E2",
                border: "2px solid #FECACA",
                borderRadius: 16,
                padding: "14px 18px",
              }}
            >
              {error}
            </p>
          )}

          <button
            className="w-full flex items-center justify-center font-extrabold transition-transform active:scale-[0.98] disabled:opacity-60"
            disabled={loading}
            style={{
              background: "#16A34A",
              color: "#FFFFFF",
              height: 124,
              borderRadius: 62,
              fontSize: 40,
              gap: 18,
              boxShadow: "0 10px 30px rgba(15,122,61,0.28)",
            }}
            type="button"
            onClick={handleStart}
          >
            {loading ? "Starting…" : "Start Now"}
            {!loading && <ArrowRight size={40} strokeWidth={3} />}
          </button>

          <button
            className="w-full flex items-center justify-center font-bold transition-colors"
            style={{
              color: "#0F7A3D",
              fontSize: 24,
              height: 80,
              borderRadius: 40,
              border: "2px solid #D6E7DC",
              background: "#FFFFFF",
              gap: 12,
            }}
            type="button"
            onClick={() => router.push("/auth")}
          >
            <UserRound size={26} strokeWidth={2.5} />
            Sign in or register to keep your credits
          </button>
        </motion.div>
      </motion.div>
    </div>
  );
}
