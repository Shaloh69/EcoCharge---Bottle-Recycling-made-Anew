/**
 * Where the kiosk's pairing QR points.
 *
 * An https URL on the public website, NOT a custom scheme like
 * `ecocharge://`. A phone without the app installed simply fails on a custom
 * scheme - nothing opens, and the person is left holding a camera at a screen.
 * An https link always resolves: the app can register to handle it, and anyone
 * without the app lands on a page offering the download, which is exactly the
 * behaviour asked for (user, 2026-09-18).
 */
export function pairingUrl(
  websiteUrl: string,
  appDownloadUrl: string,
  kioskId: number,
  token: string,
): string {
  // Fall back to the download URL's own origin path, so a host that has not
  // had WEBSITE_URL added yet still produces a working link.
  const base = (websiteUrl || appDownloadUrl.replace(/\/download\/?$/, "")).replace(/\/+$/, "");

  if (!base) return "";

  // `token` matches the API field name (session_token), so the app does not
  // have to translate between two names for the same value.
  const q = new URLSearchParams({ token, kiosk: String(kioskId) });

  return `${base}/pair?${q.toString()}`;
}
