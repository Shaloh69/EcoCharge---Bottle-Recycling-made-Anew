"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import QRCode from "react-qr-code";
import { ArrowLeft, Info, Smartphone } from "lucide-react";

import { KioskHeader } from "@/components/kiosk/KioskHeader";
import { WaveDivider } from "@/components/kiosk/WaveDivider";
import { kioskApi, session, token, userStore } from "@/lib/api";

const KIOSK_ID = process.env.NEXT_PUBLIC_KIOSK_ID ?? "1";
const API = process.env.NEXT_PUBLIC_API_URL ?? "";

const item = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

/**
 * Kiosk auth — full redo, 2026-08-11.
 *
 * Rebuilt after a screenshot at the real 1080x1920 showed the previous layout
 * breaking badly once the shell stopped being capped at 600px: the header's
 * solid band and its wave divider had a white gap between them (two separate
 * green bars), a stray mascot avatar orb sat over the header, and the whole
 * screen used its top 45% with a dead band below.
 *
 * Guest mode was REMOVED here on 2026-09-18 (user decision), and with it the
 * SS4.4 guest-credit disclosure this screen used to carry - there is no longer
 * a path that quietly discards someone's credits, so there is nothing to
 * disclose. Starting a session now means pairing a phone, and the screen also
 * has to answer the obvious next question: what if I do not have the app?
 */
export default function AuthPage() {
  const router = useRouter();
  const [timeLeft, setTimeLeft] = useState(120);

  /**
   * Real hydration bug, root-caused and fixed 2026-08-11 — this is the console
   * error that had been sitting open on the master checklist as "needs an
   * architectural fix in a future pass".
   *
   * The session token used to be generated in a `useState` initialiser from
   * `Date.now()` + `Math.random()`. That runs once during the server render and
   * again during the client render, producing two different tokens — and since
   * the token is encoded into the QR, React compared two genuinely different
   * SVG path strings and reported a hydration mismatch on every load.
   *
   * Generating it in an effect makes it unambiguously client-only: the server
   * renders the placeholder branch, the client fills it in after mount. No
   * mismatch, and the QR still refreshes exactly as before.
   */
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [qrValue, setQrValue] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const [mintKey, setMintKey] = useState(0);

  /**
   * The pairing code is issued by the SERVER, not invented here.
   *
   * It used to be `Date.now()` + `Math.random()`. Whoever holds that code can
   * collect an access token from /qr-status, so it gates a login - and
   * Math.random is not a cryptographic generator. The server now mints 128
   * bits from a CSPRNG (services/pairingService.ts).
   *
   * Still fetched in an effect rather than during render, which is what fixed
   * the old hydration mismatch: the server render has no code, the client
   * fills it in after mount.
   *
   * Re-run by `mintKey` when the code runs out. Until 2026-09-19 the
   * "Refreshes in" countdown just looped back to 2:00 on the same code, which
   * the server had expired after 3 minutes, so the screen could show a QR
   * that no phone could use (brief §11b K2: always a freshly minted code).
   */
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const data = await kioskApi.startPairing(parseInt(KIOSK_ID));

        if (cancelled) return;
        setSessionToken(data.session_token);
        // Count down the server's own figure, not our clock against its
        // expires_at, and swap a second or two early: a phone that scans in
        // the last instant then fails loudly on the old code instead of
        // pairing a code this screen has stopped listening for. An older API
        // sends no expires_in; 120 s stays inside its 180 s lifetime.
        setTimeLeft(Math.max(10, (data.expires_in ?? 122) - 2));
        // If the server could not build a link (neither WEBSITE_URL nor
        // APP_DOWNLOAD_URL set), fall back to the JSON payload older app
        // builds already understand - NOT the bare code, which carries no
        // kiosk id and would leave the app guessing which kiosk it is at.
        setQrValue(
          data.qr_url ||
            JSON.stringify({
              sessionToken: data.session_token,
              kioskId: KIOSK_ID,
            }),
        );
        setPairError(null);
      } catch {
        if (!cancelled) {
          setPairError(
            "Couldn't reach the kiosk service. Please try again in a moment.",
          );
          // Try again on the next countdown rather than never.
          setTimeLeft(15);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mintKey]);

  useEffect(() => {
    let cancelled = false;

    // The download link comes from the API so it follows the website wherever
    // it is published, rather than being baked into this build.
    void (async () => {
      try {
        const res = await fetch(`${API}/api/app-config`);

        if (!res.ok) return;
        const cfg = await res.json();

        if (!cancelled && cfg.download_url) setDownloadUrl(cfg.download_url);
      } catch {
        // A missing download link is not worth blocking the pairing screen.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Poll for QR scan completion (only once a token actually exists)
  useEffect(() => {
    if (!sessionToken) return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(
          `${API}/api/kiosk/qr-status?token=${sessionToken}`,
          {
            headers: token.get()
              ? { Authorization: `Bearer ${token.get()}` }
              : {},
          },
        );

        if (res.ok) {
          const data = await res.json();

          if (data.linked) {
            token.set(data.access_token);
            session.set(String(data.session_id));
            userStore.set(data.user);
            clearInterval(poll);
            router.push("/auth/linked");
          }
        }
      } catch {
        // polling — ignore errors
      }
    }, 2000);

    return () => clearInterval(poll);
  }, [sessionToken, router]);

  // Countdown to the code's expiry; at zero, mint a fresh one.
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (timeLeft === 0) setMintKey((k) => k + 1);
  }, [timeLeft]);

  const formatTime = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="flex flex-col flex-1" style={{ background: "#F6FBF7" }}>
      {/* ── Green header band, wave attached directly to it ──────────────── */}
      <div style={{ background: "#0F7A3D", flexShrink: 0 }}>
        <KioskHeader onDark />
        <div className="px-12 pb-8 pt-2">
          <motion.h1
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: -10 }}
            className="font-extrabold"
            style={{
              color: "#FFFFFF",
              fontSize: 62,
              lineHeight: 1.05,
              letterSpacing: "-0.025em",
            }}
          >
            How would you like
            <br />
            to continue?
          </motion.h1>
        </div>
        {/* No gap: the divider is part of this band, not a sibling below it. */}
        <div style={{ marginBottom: -1 }}>
          <WaveDivider color="#F6FBF7" />
        </div>
      </div>

      <motion.div
        animate="animate"
        className="flex-1 flex flex-col px-12 pt-2 pb-10"
        initial="initial"
        style={{ gap: 26 }}
        transition={{ staggerChildren: 0.09 }}
      >
        {/* ── Option 1: link the app (primary) ─────────────────────────── */}
        <motion.div
          className="flex flex-col items-center"
          style={{
            background: "#FFFFFF",
            border: "3px solid #16A34A",
            borderRadius: 32,
            padding: "34px 28px",
            gap: 18,
          }}
          transition={{ duration: 0.35, type: "spring", bounce: 0.22 }}
          variants={item}
        >
          <div className="flex items-center" style={{ gap: 12 }}>
            <Smartphone color="#0F7A3D" size={30} strokeWidth={2.5} />
            <p
              className="font-extrabold"
              style={{
                color: "#14231B",
                fontSize: 36,
                letterSpacing: "-0.02em",
              }}
            >
              Scan with the app
            </p>
          </div>
          <p style={{ color: "#4A6B58", fontSize: 22, textAlign: "center" }}>
            Credits go straight to your own account.
          </p>

          <div
            className="flex items-center justify-center"
            style={{
              background: "#FFFFFF",
              padding: 16,
              borderRadius: 20,
              border: "1px solid #E5EFE8",
              width: 332,
              height: 332,
            }}
          >
            {qrValue ? (
              <QRCode size={300} value={qrValue} />
            ) : (
              // Same footprint as the real QR so nothing jumps on mount.
              <div
                aria-label="Preparing code"
                role="status"
                style={{
                  width: 300,
                  height: 300,
                  borderRadius: 12,
                  background: "#F1F7F3",
                }}
              />
            )}
          </div>

          {pairError ? (
            <p
              className="text-center font-semibold"
              style={{ color: "#DC2626", fontSize: 20, maxWidth: 420 }}
            >
              {pairError}
            </p>
          ) : null}

          <p style={{ color: "#4A6B58", fontSize: 20 }}>
            Refreshes in{" "}
            <span
              className="font-bold"
              style={{ color: "#0F7A3D", fontVariantNumeric: "tabular-nums" }}
            >
              {formatTime(timeLeft)}
            </span>
          </p>
        </motion.div>

        {/* ── No app yet? ────────────────────────────────────────────────
            Guest mode was removed 2026-09-18. It is not enough to delete it:
            someone standing here without the app would simply be stuck, so
            this is the other half of that decision - a way to get the app,
            on screen, at the moment they need it.

            The pairing QR above is an https link to the website, so a phone
            with no app that scans it lands on the download page anyway. This
            block is for the person who reads before they scan. */}
        <motion.div
          style={{
            background: "#FFFFFF",
            border: "2px solid #E5EFE8",
            borderRadius: 32,
            padding: "28px 28px 30px",
          }}
          transition={{ duration: 0.3 }}
          variants={item}
        >
          <p
            className="font-extrabold"
            style={{ color: "#14231B", fontSize: 32, letterSpacing: "-0.02em" }}
          >
            No app yet?
          </p>
          <p
            style={{
              color: "#4A6B58",
              fontSize: 21,
              lineHeight: 1.45,
              marginTop: 10,
            }}
          >
            Scan this to download it, then come back and scan the code above.
          </p>

          <div className="flex items-center" style={{ gap: 22, marginTop: 18 }}>
            <div
              style={{
                background: "#FFFFFF",
                border: "2px solid #E5EFE8",
                borderRadius: 20,
                padding: 12,
                flexShrink: 0,
              }}
            >
              {downloadUrl ? (
                <QRCode size={132} value={downloadUrl} />
              ) : (
                <div
                  className="flex items-center justify-center"
                  style={{
                    width: 132,
                    height: 132,
                    color: "#8AA394",
                    fontSize: 15,
                  }}
                >
                  loading…
                </div>
              )}
            </div>
            <div className="flex" style={{ gap: 12 }}>
              <Info
                color="#0F7A3D"
                size={24}
                strokeWidth={2.5}
                style={{ flexShrink: 0, marginTop: 2 }}
              />
              <p style={{ color: "#3D5A49", fontSize: 19, lineHeight: 1.45 }}>
                Your credits stay on your account, so bottles you deposit today
                are still yours next time.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Back is always reachable — kiosk convention, and this is the only
            way out of the flow without waiting for the idle timeout. */}
        <motion.button
          className="flex items-center justify-center transition-transform active:scale-[0.98]"
          style={{
            marginTop: "auto",
            gap: 12,
            height: 76,
            borderRadius: 38,
            border: "2px solid #D6E7DC",
            color: "#4A6B58",
            fontSize: 24,
            fontWeight: 600,
          }}
          transition={{ duration: 0.3 }}
          variants={item}
          onClick={() => router.push("/")}
        >
          <ArrowLeft size={26} strokeWidth={2.5} />
          Back
        </motion.button>
      </motion.div>
    </div>
  );
}
