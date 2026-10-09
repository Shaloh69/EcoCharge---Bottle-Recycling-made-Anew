"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IconArrowBackUp, IconRecycle } from "@tabler/icons-react";

import { GuestNudge } from "@/components/kiosk/GuestNudge";
import { OutcomeScreen } from "@/components/kiosk/OutcomeScreen";
import { currentGuest, leaveToStart, type GuestUser } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { parseRejectReason, rejectionCopy } from "@/lib/rejection";

const ACCEPT_CONFIDENCE = 0.5;

/**
 * /session/result - the outcome of one bottle. Redone 2026-09-20 on the
 * shared K1 OutcomeScreen (brief 16 §11b; KIOSK-EVENTS.md rows A8, C1-C5).
 *
 * Before the redo this page waited for a tap forever, in every outcome. Now:
 *  - accepted: the credits earned, "Recycle another", and after 15 s the
 *    credit receipt (which ends the visit, K2);
 *  - rejected: the reason's one sentence, "Try again", and after 15 s - 10 s
 *    when the scanner itself failed - back to /start with the visit ended.
 * "Back to my credits" stays reachable on both, so a person who came to
 * charge is never forced through a receipt.
 *
 * Query values are untrusted: an unknown reason falls back to the generic
 * copy, and a malformed confidence is dropped rather than shown as "NaN%".
 */
export default function ResultPage() {
  return (
    <Suspense>
      <ResultContent />
    </Suspense>
  );
}

type LastDeposit = { credits_awarded?: number; volume_ml?: number | null };

function ResultContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { m } = useI18n();
  const accepted = params.get("status") === "accepted";
  const reason = parseRejectReason(params.get("reason"));
  const conf = Number(params.get("conf"));
  const copy = rejectionCopy(
    reason,
    params.get("conf") !== null && Number.isFinite(conf) ? conf : null,
    ACCEPT_CONFIDENCE,
    m,
  );
  const [last, setLast] = useState<LastDeposit | null>(null);
  const [guest, setGuest] = useState<GuestUser | null>(null);

  // Read after mount: sessionStorage does not exist in the server render.
  useEffect(() => {
    setGuest(currentGuest());
    try {
      setLast(JSON.parse(sessionStorage.getItem("lastDeposit") ?? "null"));
    } catch {
      setLast(null);
    }
  }, []);

  const back = {
    label: "Back to my credits",
    onPress: () => router.push("/session"),
  };

  if (accepted) {
    const earned = last?.credits_awarded ?? null;

    return (
      <OutcomeScreen
        aside={
          guest ? <GuestNudge guestNumber={guest.guest_number} variant="compact" /> : undefined
        }
        action={{
          label: "Recycle another",
          icon: <IconRecycle aria-hidden size={40} stroke={2.2} />,
          onPress: () => router.push("/session/deposit?mode=credit"),
        }}
        detail={
          earned !== null ? (
            <span
              className="rounded-full bg-ec-step font-label text-ec-heading tabular-nums"
              style={{ padding: "14px 34px", fontSize: 44, fontWeight: 600 }}
            >
              +{earned} {earned === 1 ? "credit" : "credits"}
              {last?.volume_ml ? (
                <span
                  className="font-sans text-ec-muted"
                  style={{ fontSize: 28, fontWeight: 400 }}
                >
                  {" "}
                  · {last.volume_ml} ml bottle
                </span>
              ) : null}
            </span>
          ) : undefined
        }
        secondary={back}
        seconds={15}
        sentence={
          earned !== null
            ? "Thank you! Your credits are already on your account."
            : "Thank you! Your bottle is in, and your account is up to date."
        }
        timeoutLabel="Your receipt in"
        title={m.result.acceptedTitle}
        tone="success"
        onTimeout={() => router.push("/receipt/credit")}
      />
    );
  }

  const machineFault = reason === "scanner_unavailable";

  return (
    <OutcomeScreen
      action={{
        label: copy.action,
        icon: <IconArrowBackUp aria-hidden size={40} stroke={2.2} />,
        onPress: () => router.push("/session/deposit?mode=credit"),
      }}
      secondary={back}
      seconds={machineFault ? 10 : 15}
      sentence={copy.body}
      timeoutLabel="Back to the start in"
      title={copy.title}
      tone={machineFault ? "fault" : "warn"}
      onTimeout={() => void leaveToStart()}
    />
  );
}
