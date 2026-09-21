import "@/styles/globals.css";
import { Metadata, Viewport } from "next";
import { ColorSchemeScript } from "@mantine/core";
import clsx from "clsx";

import { Providers } from "./providers";

import { fontHeading, fontMono, fontSans } from "@/config/fonts";

export const metadata: Metadata = {
  title: "EcoCharge Admin Console",
  description: "EcoCharge system monitoring and management",
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      suppressHydrationWarning
      className={clsx(
        fontSans.variable,
        fontHeading.variable,
        fontMono.variable,
      )}
      lang="en"
    >
      <head>
        <ColorSchemeScript defaultColorScheme="dark" />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
