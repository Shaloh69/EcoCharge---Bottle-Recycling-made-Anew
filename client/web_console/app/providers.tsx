"use client";

import * as React from "react";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";

import { cssVariablesResolver, mantineTheme } from "@/lib/mantineTheme";

import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";

/**
 * One colour-scheme system: Mantine's own. It persists the choice in
 * localStorage, follows the OS on "auto", and `ColorSchemeScript` (in the
 * root layout's <head>) sets `data-mantine-color-scheme` before first paint,
 * so there is no flash. This replaces a next-themes bridge that kept two
 * sources of truth in step with `forceColorScheme` (2026-08-11's "Mantine
 * always rendered dark" bug came from exactly that split).
 *
 * The admin ships dark first (mandate §3: "dark is default and the design
 * target"); light is a real, separately authored palette (brief T4).
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MantineProvider
      cssVariablesResolver={cssVariablesResolver}
      defaultColorScheme="dark"
      theme={mantineTheme}
    >
      <Notifications limit={5} position="top-right" />
      {children}
    </MantineProvider>
  );
}
