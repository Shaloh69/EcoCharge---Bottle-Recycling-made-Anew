import {
  Baloo_2 as FontBaloo,
  Barlow_Condensed as FontBarlowCondensed,
  IBM_Plex_Mono as FontPlexMono,
  IBM_Plex_Sans as FontPlexSans,
  Outfit as FontOutfit,
} from "next/font/google";

/**
 * Kiosk typography - settled by MEASUREMENT against the start-page image,
 * 2026-09-19 (docs/planning/16-ui-overhaul-brief.md §2.4): every candidate
 * rendered at every weight and scored against the image's own text by ink
 * overlap and width ratio at matched height.
 *
 *   "Welcome!"                 Barlow Condensed 800   (width 1.001, IoU 0.60)
 *   tagline, body, footer      IBM Plex Sans 400      (+ slight tracking)
 *   CTA label, step labels     Outfit 500/600         (width 1.000)
 *   telemetry numbers          IBM Plex Mono          (mandate)
 *   handwritten callout        traced, brand/kiosk/callout.svg - no font matched
 *
 * Baloo 2 is LEGACY: the pages not yet redone still use it via font-display.
 * Remove it with the last of them.
 */

export const fontWelcome = FontBarlowCondensed({
  subsets: ["latin"],
  weight: ["800"],
  variable: "--font-barlow-condensed",
});

export const fontLabel = FontOutfit({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-outfit",
});

export const fontSans = FontPlexSans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
});

export const fontMono = FontPlexMono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-plex-mono",
});

export const fontDisplay = FontBaloo({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-baloo",
});
