/**
 * The one colour the kiosk cannot express as a token.
 *
 * `<meta name="theme-color">` is read by the browser itself, before and
 * outside the page's CSS, so it cannot be `var(--color-ec-ground)` - it has to
 * be a literal. Keeping it here, alone and named, means the value has exactly
 * one home instead of being loose in `app/layout.tsx` (where it had drifted to
 * #F6FBF7 while the page itself was #FCF9F3).
 *
 * KEEP EQUAL TO `--color-ec-ground` in styles/globals.css.
 */
export const KIOSK_GROUND = "#FCF9F3";
