"use client";
import { useState } from "react";

import { GuestNudge } from "@/components/kiosk/GuestNudge";
import {
  ReceiptScreen,
  type ReceiptLine,
} from "@/components/kiosk/ReceiptScreen";
import { useVisitEnd } from "@/hooks/useVisitEnd";
import { currentGuest, user } from "@/lib/api";

/**
 * /receipt/guest - a guest pressed "Done" (prompt 19; KIOSK-EVENTS.md H7).
 * The sign-out screen for a temporary account: what it holds, how long it
 * keeps, and how to make it permanent. On the shared ReceiptScreen, like the
 * other two receipts, and like them the visit is ended on arrival
 * (useVisitEnd, K2) - so walking away from this screen leaves nothing open.
 *
 * Only the guest NUMBER is shown, never the PIN (it was shown once, on
 * /guest/new, and the server never returns it again).
 */
export default function GuestReceiptPage() {
  const [number, setNumber] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [until, setUntil] = useState<string | null>(null);

  const left = useVisitEnd(async () => {
    const g = currentGuest();

    if (!g) return;
    setNumber(g.guest_number);
    setUntil(
      new Date(g.guest_expires_at).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    );
    try {
      setBalance((await user.credits()).credit_balance);
    } catch {
      setBalance(g.credit_balance ?? null);
    }
  });

  const lines: ReceiptLine[] = [
    { label: "Guest number", value: number ?? "—", strong: true },
    {
      label: "Your credits",
      value:
        balance === null
          ? "—"
          : `${balance} ${balance === 1 ? "credit" : "credits"}`,
    },
    { label: "Kept until", value: until ?? "—" },
  ];

  return (
    <ReceiptScreen
      aside={
        number ? (
          <GuestNudge guestNumber={number} variant="compact" />
        ) : undefined
      }
      firstName={null}
      lines={lines}
      note="Each guest sign-in keeps it for another 30 days."
      secondsLeft={left}
    />
  );
}
