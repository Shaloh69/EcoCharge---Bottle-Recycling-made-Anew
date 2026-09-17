import type { Metadata } from "next";

import Link from "next/link";

export const metadata: Metadata = {
  title: "Link your phone",
  // The URL that reaches this page carries a live pairing code in its query
  // string. Search engines must never crawl, index or cache one.
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Where the kiosk's QR code points.
 *
 * Added 2026-09-18, when guest mode was removed (user's decision): every
 * deposit and every charge now belongs to a real account, so the kiosk screen
 * shows a pairing QR instead of a "continue as guest" button. That QR is an
 * https link rather than a JSON blob or an `ecocharge://` scheme precisely so
 * that a phone WITHOUT the app still lands somewhere useful — here — instead
 * of on a camera app reporting gibberish or a scheme nothing can open.
 *
 * What this page deliberately does NOT do:
 *
 *  - It never checks the code against the API. There is no public endpoint
 *    that says whether a pairing code exists, and adding one would turn this
 *    page into an oracle for guessing codes — a code is worth an access token
 *    (services/pairingService.ts). So the page explains rather than validates.
 *  - It never prints the code. Nothing a person can do with it by hand, and a
 *    screenshot of this page would otherwise carry a live credential.
 *  - It does not promise to open the app. Android App Links need a fixed
 *    domain verified by an assetlinks.json file hosting the app's signing
 *    fingerprint; this deployment's public hostname rotates every time the
 *    Cloudflare quick tunnel restarts, so verification could not hold. Until
 *    the site has a permanent domain, the honest instruction is the manual
 *    one below: open the app and scan the same code.
 */
export default async function PairPage({
  searchParams,
}: {
  searchParams: Promise<{ kiosk?: string; token?: string }>;
}) {
  const params = await searchParams;
  const kioskId = Number(params.kiosk);
  const kioskLabel =
    Number.isInteger(kioskId) && kioskId > 0 ? `Kiosk #${kioskId}` : "a kiosk";

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-eco-green-100 text-3xl">
          📱
        </div>
        <h1 className="mt-6 font-display text-3xl font-extrabold text-eco-green-800">
          You scanned {kioskLabel}
        </h1>
        <p className="mt-4 text-[var(--color-muted)]">
          Linking happens inside the EcoCharge app, not in this browser — that
          is what ties the bottles you deposit and the credits you spend to
          your account.
        </p>
      </div>

      <div className="mt-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8">
        <h2 className="font-display text-lg font-bold text-eco-green-800">
          If you already have the app
        </h2>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-[var(--color-muted)]">
          <li>Open EcoCharge and sign in.</li>
          <li>
            Tap <strong>Scan kiosk</strong>.
          </li>
          <li>Point it at the same QR code on the kiosk screen.</li>
        </ol>
        <p className="mt-4 text-xs text-[var(--color-muted)]">
          The code on screen is good for a few minutes and is used once. If the
          app says it has expired, tap the kiosk screen for a fresh one — you
          have lost nothing.
        </p>
      </div>

      <div className="mt-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8">
        <h2 className="font-display text-lg font-bold text-eco-green-800">
          If you don&apos;t have it yet
        </h2>
        <p className="mt-3 text-sm text-[var(--color-muted)]">
          Install the app, create an account, then scan the kiosk code again
          from inside it. Installing takes longer than this code lasts, so
          expect to scan a second time — that is normal, not an error.
        </p>
        <Link
          href="/download"
          className="mt-6 inline-flex items-center gap-2 rounded-md bg-eco-green-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-eco-green-700"
        >
          Get the app
        </Link>
        <p className="mt-4 text-xs text-[var(--color-muted)]">
          New to EcoCharge?{" "}
          <Link href="/how-it-works" className="underline">
            See how a kiosk works
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
