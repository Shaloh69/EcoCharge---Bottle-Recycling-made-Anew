import "@/styles/globals.css";

import { Metadata, Viewport } from "next";
import clsx from "clsx";

import { Providers } from "./providers";

import { KIOSK_GROUND } from "@/lib/brand/theme";
import { KioskRoot } from "@/components/kiosk/KioskRoot";
import {
  fontDisplay,
  fontLabel,
  fontMono,
  fontSans,
  fontWelcome,
} from "@/config/fonts";

export const metadata: Metadata = {
  title: "EcoCharge Kiosk",
  description: "Recycle bottles. Earn charging credits.",
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = {
  // The browser's own UI colour: a meta tag cannot read a CSS variable.
  themeColor: KIOSK_GROUND,
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The next/font variables go on <html>, not <body>. Tailwind v4 emits the
    // theme's `--font-sans: var(--font-plex-sans), ...` on :root, and a var()
    // on :root that names a variable defined only on <body> is invalid there -
    // so every font utility fell back to the system stack. Found 2026-09-20:
    // no kiosk page had ever rendered in its intended fonts.
    <html
      suppressHydrationWarning
      className={clsx(
        fontDisplay.variable,
        fontWelcome.variable,
        fontLabel.variable,
        fontSans.variable,
        fontMono.variable,
      )}
      lang="en"
    >
      <head />
      <body className="font-sans antialiased">
        <Providers
          themeProps={{
            attribute: "class",
            defaultTheme: "light",
            forcedTheme: "light",
          }}
        >
          <KioskRoot>{children}</KioskRoot>
        </Providers>
      </body>
    </html>
  );
}
