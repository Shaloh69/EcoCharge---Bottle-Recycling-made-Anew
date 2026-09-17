"use client";

import type { BinStatus } from "@/lib/api";

import { Progress, Text, Group } from "@mantine/core";

/**
 * Bin-level gauge — thresholds match the server's real alert logic exactly
 * (docs/planning/02-design-mandate.md SS3): green < 80%, amber 80-94%,
 * red >= 95%. Don't invent separate UI thresholds from the ones AUDIT.md
 * and the /alerts endpoint actually use.
 */
function levelColor(level: number): string {
  if (level >= 95) return "dangerRed";
  if (level >= 80) return "warningAmber";

  return "successLime";
}

/**
 * NULL IS NOT ZERO.
 *
 * The server returns null whenever the bin ultrasonic cannot be believed - no
 * echo, no reading, or a distance outside the bin (services/binLevelService.ts).
 * Every caller here used to pass `?? 0`, so an unmeasurable bin rendered as a
 * confident empty one: a green bar reading 0% on a bin that could be
 * overflowing. That is live right now, because all three ultrasonics report the
 * firmware's no-echo constant. An operator glancing at the dashboard would see
 * three healthy green bars and no hint that nothing is being measured at all.
 */
export function BinGauge({
  level,
  status,
}: {
  level: number | null;
  status?: BinStatus;
}) {
  if (level === null || level === undefined) {
    const why =
      status === "no_echo"
        ? "sensor not responding"
        : status === "out_of_range"
          ? "reading outside the bin"
          : status === "bad_calibration"
            ? "set bin distances in Settings"
            : "no reading";

    return (
      <Group gap="sm" w="100%" wrap="nowrap">
        <Progress
          color="gray"
          flex={1}
          radius="xl"
          size="md"
          striped
          value={100}
        />
        <Text
          c="dimmed"
          ff="var(--font-mono)"
          fw={700}
          size="xs"
          ta="right"
          w={40}
        >
          —
        </Text>
        <Text c="dimmed" size="xs" style={{ whiteSpace: "nowrap" }}>
          {why}
        </Text>
      </Group>
    );
  }

  const color = levelColor(level);

  return (
    <Group gap="sm" w="100%" wrap="nowrap">
      <Progress
        animated={level >= 95}
        color={color}
        flex={1}
        radius="xl"
        size="md"
        striped={level >= 95}
        value={level}
      />
      <Text
        c={color}
        ff="var(--font-mono)"
        fw={700}
        size="xs"
        ta="right"
        w={40}
      >
        {level}%
      </Text>
    </Group>
  );
}
