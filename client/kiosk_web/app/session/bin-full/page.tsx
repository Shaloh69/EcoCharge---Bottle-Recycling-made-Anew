"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconBatteryCharging2, IconDoorExit } from "@tabler/icons-react";

import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { leaveToStart, user } from "@/lib/api";

/**
 * /session/bin-full - the server refused a deposit with 409 bin_full (matrix
 * row B2). Redone 2026-09-20 on the K1 OutcomeScreen: before, it waited for a
 * tap forever.
 *
 * Kept from the 2026-08 design (mandate §4.4), because they were right: a
 * warn tone, not red - it is not the person's fault; "no credits were taken";
 * and charging stays a live next step, so a full bin is not a dead end for
 * someone who already has credits.
 */
export default function BinFullPage() {
  const router = useRouter();
  const [credits, setCredits] = useState<number | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setCredits((await user.credits()).credit_balance);
      } catch {
        setCredits(null);
      }
    })();
  }, []);

  const canCharge = (credits ?? 0) > 0;

  return (
    <OutcomeScreen
      action={
        canCharge
          ? {
              label: "Charge with my credits",
              icon: <IconBatteryCharging2 aria-hidden size={40} stroke={2.2} />,
              onPress: () => router.push("/session/charging"),
            }
          : {
              label: "Done for now",
              icon: <IconDoorExit aria-hidden size={40} stroke={2.2} />,
              onPress: () => void leaveToStart(),
            }
      }
      secondary={
        canCharge
          ? {
              label: "Back to my credits",
              onPress: () => router.push("/session"),
            }
          : undefined
      }
      seconds={15}
      sentence="Thank you for recycling! The bin can't take another bottle right now, and no credits were taken."
      timeoutLabel="Back to the start in"
      title="The bin is full"
      tone="warn"
      onTimeout={() => void leaveToStart()}
    />
  );
}
