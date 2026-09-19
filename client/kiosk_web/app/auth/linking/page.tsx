import { redirect } from "next/navigation";

/**
 * /auth/linking was the guest flow's "waiting for your phone" interstitial.
 * Guest mode was removed 2026-09-18, and since then nothing navigated here
 * (checked 2026-09-20: no reference in the kiosk or the app). What was left
 * was a screen that faked progress - three pulsing dots, then a jump to
 * /auth/linked after a fixed 4 s whether or not a phone had linked.
 *
 * There is no real state for it to show: the kiosk learns a phone linked only
 * when /auth's poll returns `linked`, and by then the visit exists. So instead
 * of redesigning fake progress (brief 16 R1 redoes pages, it does not keep
 * dead ones), a stale URL lands on the real pairing screen.
 */
export default function Linking() {
  redirect("/auth");
}
