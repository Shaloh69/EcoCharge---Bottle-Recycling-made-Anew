import {
  Barlow_Condensed as FontBarlowCondensed,
  IBM_Plex_Mono as FontPlexMono,
  IBM_Plex_Sans as FontPlexSans,
  Outfit as FontOutfit,
} from "next/font/google";

/**
 * The brand faces measured from the kiosk image (docs/planning/16-ui-overhaul-brief.md
 * §2.4): Barlow Condensed for display, IBM Plex Sans for body, Outfit for buttons
 * and labels, IBM Plex Mono for every number that is data (B2). The same set the
 * kiosk and admin console use, so the four surfaces read as one product.
 */
export const fontDisplay = FontBarlowCondensed({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-barlow",
});

export const fontSans = FontPlexSans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
});

export const fontLabel = FontOutfit({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-outfit",
});

export const fontMono = FontPlexMono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-plex-mono",
});
