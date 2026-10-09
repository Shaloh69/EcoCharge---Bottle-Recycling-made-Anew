"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  ReceiptScreen,
  type ReceiptLine,
} from "@/components/kiosk/ReceiptScreen";
import { GuestNudge } from "@/components/kiosk/GuestNudge";
import { useVisitEnd } from "@/hooks/useVisitEnd";
import { currentGuest, userStore, type ChargingSession } from "@/lib/api";

/**
 * /receipt/charge - charging has started on a port. Redone 2026-09-20 on the
 * shared ReceiptScreen.
 *
 * The figures come from the session /api/charging/start returned (stored by
 * the charging page), read before useVisitEnd ends the visit (K2). The most
 * useful line on this screen is the instruction - which slot to plug into -
 * so it is the note under the receipt. Missing figures read "—"; the old
 * receipt fell back to a made-up "10 min".
 */
export default function ChargeReceiptPage() {
  return (
    <Suspense>
      <ChargeReceipt />
    </Suspense>
  );
}

function ChargeReceipt() {
  const params = useSearchParams();
  const [cs, setCs] = useState<Partial<ChargingSession> | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  // Read in the snapshot: the visit (and its storage) ends right after it.
  const [guestNo, setGuestNo] = useState<string | null>(null);

  const left = useVisitEnd(() => {
    setFirst(userStore.get()?.name?.trim().split(/\s+/)[0] ?? null);
    setGuestNo(currentGuest()?.guest_number ?? null);
    try {
      setCs(JSON.parse(sessionStorage.getItem("chargingSession") ?? "null"));
    } catch {
      setCs(null);
    }
  });

  const slot = cs?.port_number ?? (Number(params.get("station")) || null);
  const minutes =
    typeof cs?.duration_seconds === "number"
      ? Math.round(cs.duration_seconds / 60)
      : null;
  const ends =
    cs?.started_at && typeof cs.duration_seconds === "number"
      ? new Date(
          new Date(cs.started_at).getTime() + cs.duration_seconds * 1000,
        ).toLocaleTimeString("en-PH", {
          hour: "numeric",
          minute: "2-digit",
        })
      : null;
  const lines: ReceiptLine[] = [
    { label: "Charging on", value: slot ? `Slot ${slot}` : "—", strong: true },
    { label: "Time bought", value: minutes === null ? "—" : `${minutes} min` },
    {
      label: "Credits used",
      value: typeof cs?.credits_used === "number" ? `${cs.credits_used}` : "—",
    },
    { label: "Ends at", value: ends ?? "—" },
  ];

  return (
    <ReceiptScreen
      firstName={first}
      lines={lines}
      note={
        slot
          ? `Plug your phone into slot ${slot} — it's charging now.`
          : "Your phone is charging now."
      }
      aside={guestNo ? <GuestNudge guestNumber={guestNo} variant="compact" /> : undefined}
      secondsLeft={left}
    />
  );
}
