"use client";

import {
  SegmentedControl,
  useMantineColorScheme,
  VisuallyHidden,
} from "@mantine/core";
import { useMounted } from "@mantine/hooks";
import { Monitor, Moon, Sun } from "lucide-react";

const OPTIONS = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "auto", label: "System", Icon: Monitor },
  { value: "dark", label: "Dark", Icon: Moon },
] as const;

/**
 * Light / System / Dark as one visible choice (T5). It was a single button
 * that cycled dark -> light -> system, which took two clicks to get from light
 * to dark and showed "system" looking identical to "light" on a light OS.
 * A radio group also says which one is on, by itself.
 *
 * The choice lives in localStorage, so the server cannot know it: until the
 * browser has mounted, both sides render the same neutral state, or React
 * reports a hydration mismatch on every load.
 */
export function ThemeToggle() {
  const { colorScheme: chosen, setColorScheme } = useMantineColorScheme();
  const mounted = useMounted();

  return (
    <SegmentedControl
      aria-label="Colour theme"
      data={OPTIONS.map(({ value, label, Icon }) => ({
        value,
        label: (
          <>
            <Icon aria-hidden size={16} strokeWidth={1.75} />
            <VisuallyHidden>{label}</VisuallyHidden>
          </>
        ),
      }))}
      radius="xl"
      size="md"
      styles={{
        label: {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: 44,
          minHeight: 44,
          padding: 0,
        },
      }}
      value={mounted ? chosen : "auto"}
      onChange={(v) => setColorScheme(v as "light" | "dark" | "auto")}
    />
  );
}
