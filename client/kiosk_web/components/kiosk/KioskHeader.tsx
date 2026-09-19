"use client";

import { useEffect, useState } from "react";

import { useAiHealth } from "@/hooks/useAiHealth";
import { leaveToStart, userStore } from "@/lib/api";

const AI_DOT_COLOR: Record<string, string> = {
  checking: "#9CA3AF",
  online: "#16A34A",
  offline: "#DC2626",
};

/**
 * Real, systemic fix, 2026-08-11: this was hardcoded dark
 * (rgba(7,18,10,0.92) + backdrop-blur) on every single page in the app,
 * directly contradicting docs/planning/02-design-mandate.md SS4's light
 * identity. Defaults to light now (white, per SS4's real panel color);
 * `onDark` is the one legitimate exception — a header sitting directly on
 * a solid-color hero block (e.g. the auth page's green header region above
 * the wave divider), where light text genuinely is correct.
 */
export function KioskHeader({
  showAccount = false,
  onDark = false,
}: {
  showAccount?: boolean;
  onDark?: boolean;
}) {
  const aiStatus = useAiHealth();
  // Read after mount: sessionStorage does not exist in the server render.
  const [initial, setInitial] = useState("·");

  useEffect(() => {
    const name: string | undefined = userStore.get()?.name;

    if (name?.trim()) setInitial(name.trim()[0].toUpperCase());
  }, []);
  const textColor = onDark ? "#FFFFFF" : "#14231B";
  const mutedColor = onDark ? "rgba(255,255,255,0.65)" : "#7C9587";

  return (
    <div
      style={{
        position: "sticky",
        top: 0,
        zIndex: 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 20px",
        background: onDark ? "transparent" : "#FFFFFF",
        borderBottom: onDark ? "none" : "1px solid #E5EFE8",
        flexShrink: 0,
      }}
    >
      {/* Brand */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 22 }}>🌿</span>
        <div>
          <p
            style={{
              color: textColor,
              fontSize: 17,
              fontWeight: 800,
              letterSpacing: "-0.02em",
              lineHeight: 1,
              margin: 0,
            }}
          >
            EcoCharge
          </p>
          <p
            style={{
              color: mutedColor,
              fontSize: 9,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              margin: 0,
              marginTop: 2,
            }}
          >
            Kiosk Station
          </p>
        </div>
      </div>

      {/* Right side */}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {/* AI status dot */}
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span
            style={{
              display: "inline-block",
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: AI_DOT_COLOR[aiStatus],
              transition: "background 0.4s",
            }}
          />
          <span
            style={{
              color: mutedColor,
              fontSize: 9,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
            }}
          >
            AI
          </span>
        </div>

        {/* The visit's "Done" (brief §11b K2). This was a hard-coded "A"
            avatar that looked tappable and did nothing, so a person who had
            finished had no way to end their session except walking away. */}
        {showAccount && (
          <button
            aria-label="Done - sign out of this kiosk"
            style={{
              height: 44,
              padding: "0 16px 0 4px",
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              gap: 10,
              color: onDark ? "#FFFFFF" : "#15803D",
              fontWeight: 700,
              fontSize: 16,
              cursor: "pointer",
              background: onDark ? "rgba(255,255,255,0.20)" : "#DCFCE7",
              border: onDark
                ? "1.5px solid rgba(255,255,255,0.40)"
                : "1.5px solid #BBF7D0",
              flexShrink: 0,
            }}
            type="button"
            onClick={() => void leaveToStart()}
          >
            <span
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1.5px solid currentColor",
                fontSize: 14,
              }}
            >
              {initial}
            </span>
            Done
          </button>
        )}
      </div>
    </div>
  );
}
