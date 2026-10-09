"use client";
import QRCode from "react-qr-code";
import { IconDeviceMobileUp } from "@tabler/icons-react";

import { useWebsiteUrl } from "@/hooks/useWebsiteUrl";

/**
 * "Create an account in the app so you don't lose these credits" - shown
 * everywhere a GUEST is (prompt 19, user 2026-10-03; KIOSK-EVENTS.md H6/H7).
 * A guest is one person's own temporary account; this band is how they learn
 * to make it permanent.
 *
 * Template: Flowbite's informational banner (MIT) - a heading and one line of
 * copy on the left, the one action on the right. Its close button is not
 * taken: the nudge is the point, and it costs nothing to leave up.
 *
 * The QR is the website's MAIN page (user 2026-10-01), never the APK.
 *  - `band`: the hub's info band (960 x 300), with "Save to my app".
 *  - `compact`: a 960 x 116 strip under an outcome or a receipt.
 */
export function GuestNudge({
  guestNumber,
  variant,
  onSave,
}: {
  guestNumber: string;
  variant: "band" | "compact";
  /** The hub only: pair the app now and move these credits into it (D3). */
  onSave?: () => void;
}) {
  const site = useWebsiteUrl();
  const band = variant === "band";
  const qr = band ? 168 : 88;

  return (
    <section
      aria-label="Keep your guest credits"
      className="flex items-center rounded-[36px] bg-ec-step text-ec-ink"
      style={{
        width: 960,
        height: band ? 300 : 116,
        padding: band ? "0 36px 0 40px" : "0 18px 0 32px",
        gap: band ? 32 : 24,
      }}
    >
      <IconDeviceMobileUp
        aria-hidden
        // Aligned with the heading on the tall band, not the whole stack.
        className={`shrink-0 text-ec-icon-charge ${band ? "self-start" : ""}`}
        style={band ? { marginTop: 50 } : undefined}
        size={band ? 64 : 48}
        stroke={2.1}
      />
      <div className="min-w-0 flex-1">
        <p
          className="m-0 font-label text-ec-label"
          style={{ fontSize: band ? 32 : 26, fontWeight: 600, lineHeight: 1.2 }}
        >
          You&apos;re on guest account{" "}
          <span className="font-mono text-ec-heading tabular-nums">
            {guestNumber}
          </span>
        </p>
        <p
          className="m-0 font-sans"
          style={{
            fontSize: band ? 26 : 24,
            lineHeight: 1.35,
            marginTop: band ? 8 : 2,
          }}
        >
          {band
            ? "Create an account in the EcoCharge app so you don't lose these credits."
            : "Make an account in the app to keep these credits."}
        </p>
        {band && onSave && (
          // pointer-events-auto: the hub's <main> is pointer-events-none and
          // only its controls opt back in. Without it this tap fell through.
          <button
            className="pointer-events-auto flex items-center rounded-full bg-ec-cta font-label text-ec-on-cta outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97] active:bg-ec-cta-pressed"
            style={{
              marginTop: 18,
              height: 76,
              padding: "0 32px",
              fontSize: 28,
              fontWeight: 500,
            }}
            type="button"
            onClick={onSave}
          >
            Already have the app? Save to it
          </button>
        )}
      </div>
      <figure
        className="m-0 flex shrink-0 flex-col items-center"
        style={{ gap: 4 }}
      >
        <div
          className="flex items-center justify-center rounded-2xl bg-ec-panel text-ec-text"
          style={{ width: qr + 20, height: qr + 20 }}
        >
          {site ? (
            <QRCode
              bgColor="transparent"
              fgColor="currentColor"
              size={qr}
              title="The EcoCharge website"
              value={site}
            />
          ) : (
            <div
              className="skeleton-pulse rounded-xl bg-ec-sheet"
              style={{ width: qr, height: qr }}
            />
          )}
        </div>
        {band && (
          <figcaption
            className="font-sans text-ec-ink"
            style={{ fontSize: 22 }}
          >
            Get the app
          </figcaption>
        )}
      </figure>
    </section>
  );
}
