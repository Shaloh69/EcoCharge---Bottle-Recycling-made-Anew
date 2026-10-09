"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconLogout2 } from "@tabler/icons-react";

import { currentGuest, leaveToStart, userStore } from "@/lib/api";

/**
 * The header on every page inside a visit (redo 2026-09-20): the logo, the
 * person's first name, and "Done" - which ends the visit completely (brief
 * §11b K2: leaveToStart ends the server session, clears storage, lands on
 * /start). It replaced KioskHeader, which was retired with the last page
 * of the kiosk redo (2026-09-20).
 *
 * The name is read after mount: sessionStorage does not exist in the server
 * render, and reading it during render is a hydration mismatch (/auth/linked
 * had exactly that bug).
 *
 * Placed in 1080x1920 stage coordinates (KioskStage), top 44-132.
 */
export function VisitHeader() {
  const router = useRouter();
  const [first, setFirst] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);

  useEffect(() => {
    const name: string | undefined = userStore.get()?.name;
    const g = currentGuest();

    // A guest's chip shows the whole "Guest 12345": it is the number they
    // will need next time (prompt 19).
    setFirst(g ? g.name : (name?.trim().split(/\s+/)[0] ?? null));
    setIsGuest(g !== null);
  }, []);

  return (
    <header>
      <img
        alt="EcoCharge"
        className="pointer-events-none absolute select-none"
        src="/brand/ecocharge-logo.svg"
        style={{ left: 60, top: 44, width: 300, height: 88 }}
      />
      <div
        className="absolute flex items-center"
        style={{ right: 60, top: 52, gap: 14 }}
      >
        {first && (
          <span
            className="flex items-center rounded-full bg-ec-step font-label text-ec-label"
            style={{
              height: 72,
              padding: "0 22px 0 8px",
              gap: 12,
              fontSize: 28,
              fontWeight: 500,
            }}
          >
            <span
              aria-hidden
              className="flex items-center justify-center rounded-full bg-ec-badge text-ec-on-cta"
              style={{ width: 56, height: 56, fontSize: 28, fontWeight: 600 }}
            >
              {first[0].toUpperCase()}
            </span>
            {first}
          </span>
        )}
        <button
          className="flex items-center rounded-full border-2 border-ec-line bg-ec-panel font-label text-ec-ink outline-none transition-transform duration-100 focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading active:scale-[0.97]"
          style={{
            height: 72,
            padding: "0 28px 0 20px",
            gap: 10,
            fontSize: 28,
            fontWeight: 500,
          }}
          type="button"
          // A guest leaves through their own receipt (KIOSK-EVENTS H7), which
          // ends the visit on arrival; everyone else leaves at once (K2).
          onClick={() => (isGuest ? router.push("/receipt/guest") : void leaveToStart())}
        >
          <IconLogout2 aria-hidden size={32} stroke={2.2} />
          Done
        </button>
      </div>
    </header>
  );
}
