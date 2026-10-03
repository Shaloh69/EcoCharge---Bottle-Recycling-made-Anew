import type { GuestCreated } from "@/lib/api";

/**
 * The one-time hand-off of a new guest's number and PIN from /guest (which
 * creates the account) to /guest/new (which shows it).
 *
 * Module memory on purpose, never sessionStorage: the PIN must be shown ONCE
 * (KIOSK-EVENTS H5). A reload of /guest/new starts a fresh JS heap, finds
 * nothing here, and says so instead of showing the PIN again; leaveToStart()
 * is a full page load, so it wipes this too.
 */
let pending: Pick<GuestCreated, "guest_number" | "pin" | "expiry_days"> | null = null;

export function holdReveal(r: GuestCreated) {
  if (forgetTimer) clearTimeout(forgetTimer);
  forgetTimer = null;
  pending = { guest_number: r.guest_number, pin: r.pin, expiry_days: r.expiry_days };
}

/**
 * Forgotten a few seconds after the first read, not at it: KioskRoot's
 * AnimatePresence renders the incoming page inside the OUTGOING route's
 * container during its exit, so /guest/new mounts twice as two separate
 * instances. Forgetting at the first read left the real one with nothing
 * (found 2026-10-03). A reload still finds nothing: module memory never
 * survives a page load.
 */
const FORGET_AFTER_MS = 5000;
let forgetTimer: ReturnType<typeof setTimeout> | null = null;

export function takeReveal() {
  const r = pending;

  if (r && !forgetTimer) {
    forgetTimer = setTimeout(() => {
      pending = null;
      forgetTimer = null;
    }, FORGET_AFTER_MS);
  }

  return r;
}
