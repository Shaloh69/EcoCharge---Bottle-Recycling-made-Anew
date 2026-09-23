import type { Metadata } from "next";

import "./globals.css";
import { fontDisplay, fontLabel, fontMono, fontSans } from "@/config/fonts";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { themeInitScript } from "@/lib/theme";

export const metadata: Metadata = {
  title: {
    default: "EcoCharge — Recycle bottles, earn charging credits",
    template: "%s — EcoCharge",
  },
  description:
    "EcoCharge turns recycled PET bottles into free phone-charging credits through an AI-graded reverse-vending kiosk.",
  icons: { icon: "/favicon.ico" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontDisplay.variable} ${fontSans.variable} ${fontLabel.variable} ${fontMono.variable} h-full antialiased`}
    >
      <head>
        {/* data-theme is set here before paint, so React sees a changed
            attribute it didn't render - hence suppressHydrationWarning. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
