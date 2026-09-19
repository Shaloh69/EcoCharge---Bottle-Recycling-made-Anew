"use client";
import { useState } from "react";
import { motion } from "framer-motion";

import { KioskHeader } from "@/components/kiosk/KioskHeader";
import { MascotAvatar } from "@/components/kiosk/MascotDisplay";
import { useVisitEnd } from "@/hooks/useVisitEnd";
import { leaveToStart, user } from "@/lib/api";

const item = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

const creditsLabel = (n: number | null) =>
  n === null ? "—" : `${n} credit${n === 1 ? "" : "s"}`;

export default function CreditReceiptPage() {
  // Read before the visit ends, which is the moment this screen shows. Until
  // 2026-09-19 this page printed a hard-coded "+ 5 min" and "10 min" whatever
  // had actually happened.
  const [earned, setEarned] = useState<number | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const left = useVisitEnd(async () => {
    const last = JSON.parse(sessionStorage.getItem("lastDeposit") ?? "null");

    if (typeof last?.credits_awarded === "number") {
      setEarned(last.credits_awarded);
    }
    setBalance((await user.credits()).credit_balance);
  });

  return (
    <div className="flex flex-col flex-1">
      <KioskHeader showAccount />

      <motion.div
        animate="animate"
        className="flex-1 flex flex-col items-center justify-center px-8 gap-7"
        initial="initial"
        transition={{ staggerChildren: 0.1 }}
      >
        {/* Receipt card */}
        <motion.div
          className="glass-white rounded-3xl p-9 w-full shadow-2xl flex flex-col items-center gap-5"
          transition={{ duration: 0.4, type: "spring", bounce: 0.3 }}
          variants={item}
        >
          {/* Success icon */}
          <div
            className="w-24 h-24 rounded-full flex items-center justify-center text-5xl"
            style={{
              background: "#16A34A",
              boxShadow: "0 8px 28px rgba(22,163,74,0.30)",
            }}
          >
            💳
          </div>

          <h2 className="text-green-700 text-3xl font-extrabold">
            Credits Added!
          </h2>

          <div className="w-full border-t border-gray-100 pt-5 space-y-4 text-center">
            <div
              className="rounded-2xl px-5 py-4"
              style={{
                background: "rgba(76,175,80,0.08)",
                border: "1px solid rgba(76,175,80,0.2)",
              }}
            >
              <p className="text-gray-400 text-xs uppercase tracking-widest mb-2">
                Credits Earned
              </p>
              <p className="text-green-700 text-4xl font-extrabold">
                {earned === null ? "—" : `+ ${creditsLabel(earned)}`}
              </p>
            </div>

            <div
              className="rounded-2xl px-5 py-4"
              style={{ background: "rgba(0,0,0,0.04)" }}
            >
              <p className="text-gray-400 text-xs uppercase tracking-widest mb-2">
                Total Balance
              </p>
              <p className="text-gray-800 text-3xl font-extrabold">
                {creditsLabel(balance)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-1">
            <span className="text-2xl">🌿</span>
            <span className="text-green-700 font-bold text-lg">EcoCharge</span>
          </div>
        </motion.div>

        <motion.div
          transition={{ duration: 0.4, type: "spring", bounce: 0.3 }}
          variants={item}
        >
          <MascotAvatar mood="happy" />
        </motion.div>

        <motion.p
          className="text-[#4A6B58] text-base text-center max-w-xs leading-relaxed"
          transition={{ duration: 0.3 }}
          variants={item}
        >
          Credits saved to your account. Use them anytime to charge your phone.
          You&apos;re signed out of this kiosk.
        </motion.p>

        <motion.button
          className="glass-btn-primary w-full py-6 rounded-2xl text-2xl font-extrabold transition-all active:scale-95"
          transition={{ duration: 0.3 }}
          variants={item}
          onClick={() => void leaveToStart()}
        >
          Thank You 🎉
        </motion.button>

        <p aria-live="polite" className="text-base opacity-80">
          Back to the start screen in {left} s
        </p>
      </motion.div>
    </div>
  );
}
