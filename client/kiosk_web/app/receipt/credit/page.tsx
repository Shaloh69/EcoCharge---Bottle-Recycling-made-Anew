"use client";
import { useState } from "react";

import {
  ReceiptScreen,
  type ReceiptLine,
} from "@/components/kiosk/ReceiptScreen";
import { GuestNudge } from "@/components/kiosk/GuestNudge";
import { useVisitEnd } from "@/hooks/useVisitEnd";
import { currentGuest, kioskApi, user, userStore } from "@/lib/api";

/**
 * /receipt/credit - after a bottle was accepted (matrix A8, B5). Redone
 * 2026-09-20 on the shared ReceiptScreen.
 *
 * useVisitEnd snapshots the figures WHILE the session still exists, then ends
 * the visit at once (brief §11b K2) - so everything shown here is read first:
 * the credits this bottle earned, the balance now, and what it buys. A figure
 * that could not be read shows "—", never a made-up number (the old receipt
 * printed "+ 5 min" whatever had happened).
 */
export default function CreditReceiptPage() {
  const [earned, setEarned] = useState<number | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [perCredit, setPerCredit] = useState<number | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  // Read in the snapshot: the visit (and its storage) ends right after it.
  const [guestNo, setGuestNo] = useState<string | null>(null);

  const left = useVisitEnd(async () => {
    setFirst(userStore.get()?.name?.trim().split(/\s+/)[0] ?? null);
    setGuestNo(currentGuest()?.guest_number ?? null);
    try {
      const last = JSON.parse(sessionStorage.getItem("lastDeposit") ?? "null");

      if (typeof last?.credits_awarded === "number")
        setEarned(last.credits_awarded);
    } catch {
      /* no deposit on record: the line reads "—" */
    }
    const [c, t] = await Promise.allSettled([
      user.credits(),
      kioskApi.tariff(),
    ]);

    if (c.status === "fulfilled") setBalance(c.value.credit_balance);
    if (t.status === "fulfilled") setPerCredit(t.value.minutes_per_credit);
  });

  const credits = (n: number | null, plus = false) =>
    n === null
      ? "—"
      : `${plus ? "+" : ""}${n} ${n === 1 ? "credit" : "credits"}`;
  const lines: ReceiptLine[] = [
    { label: "Bottle recycled", value: credits(earned, true), strong: true },
    { label: "Your balance", value: credits(balance) },
    {
      label: "Worth",
      value:
        balance !== null && perCredit !== null
          ? `${balance * perCredit} min of charging`
          : "—",
    },
  ];

  return (
    <ReceiptScreen
      firstName={first}
      lines={lines}
      note={
        guestNo
          ? "Sign in within 30 days to keep these credits."
          : "Your credits stay on your account — charge any time."
      }
      aside={guestNo ? <GuestNudge guestNumber={guestNo} variant="compact" /> : undefined}
      secondsLeft={left}
    />
  );
}
