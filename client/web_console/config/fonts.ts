import {
  IBM_Plex_Mono as FontPlexMono,
  IBM_Plex_Sans as FontPlexSans,
  Space_Grotesk as FontSpaceGrotesk,
} from "next/font/google";

/**
 * "Operations Console" typography - mandate §3: Space Grotesk (headings and
 * nav), IBM Plex Sans (body), IBM Plex Mono for every telemetry number
 * (voltage, current, watts, bin %, credits, countdowns).
 *
 * Body was Manrope in the code although the mandate says IBM Plex Sans; it is
 * Plex Sans now (2026-09-22), which also puts the console and the kiosk on the
 * same text and number faces.
 *
 * The three `.variable` classes go on <html>, not <body>: Tailwind v4 emits
 * `--font-*` on :root, so a variable defined lower down never reaches it and
 * every font utility silently falls back to the system stack (found on the
 * kiosk 2026-09-20, where no page had ever rendered in its own fonts).
 */

export const fontHeading = FontSpaceGrotesk({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-space-grotesk",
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
