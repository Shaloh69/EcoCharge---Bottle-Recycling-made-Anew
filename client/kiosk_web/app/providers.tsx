"use client";

import type { ThemeProviderProps } from "next-themes";

import * as React from "react";
import { MotionConfig } from "framer-motion";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { Toaster } from "sonner";

export interface ProvidersProps {
  children: React.ReactNode;
  themeProps?: ThemeProviderProps;
}

export function Providers({ children, themeProps }: ProvidersProps) {
  return (
    <NextThemesProvider
      {...themeProps}
      attribute="class"
      defaultTheme="light"
      forcedTheme="light"
    >
      <Toaster
        offset={24}
        position="bottom-center"
        toastOptions={{
          classNames: {
            toast: "font-sans rounded-lg",
          },
        }}
        visibleToasts={3}
      />
      {/* globals.css freezes CSS animations under prefers-reduced-motion;
          framer-motion animates from JS and ignores that rule, so it is told
          here (brief B8: every motion off under reduced motion). */}
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </NextThemesProvider>
  );
}
