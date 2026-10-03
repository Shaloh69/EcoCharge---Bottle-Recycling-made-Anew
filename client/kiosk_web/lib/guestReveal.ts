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
  pending = { guest_number: r.guest_number, pin: r.pin, expiry_days: r.expiry_days };
}

/** Read and forget. */
export function takeReveal() {
  const r = pending;

  pending = null;

  return r;
}
