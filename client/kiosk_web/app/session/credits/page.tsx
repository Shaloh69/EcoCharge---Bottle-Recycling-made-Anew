import { redirect } from "next/navigation";

/**
 * /session/credits was the old "your credits" page after a deposit. Retired
 * 2026-09-20 in the UI redo: nothing navigates here any more (the result page
 * now counts down to the credit receipt, and the balance lives on the hub, in
 * big type, on every visit), and it carried two bugs of its own:
 *  - it read `lastDeposit` from sessionStorage at MODULE scope, i.e. once per
 *    app load, so it could show the previous person's deposit to the next;
 *  - it labelled credits as minutes ("+2 min credit earned").
 * A stale URL lands on the hub, which shows the same balance correctly.
 */
export default function Credits() {
  redirect("/session");
}
