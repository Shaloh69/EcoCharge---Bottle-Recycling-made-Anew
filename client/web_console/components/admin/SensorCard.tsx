"use client";

import { Badge, Card, Group, Stack, Text, Tooltip } from "@mantine/core";

import type { UltrasonicFault, UltrasonicReading } from "@/lib/api";

/**
 * The machine's own sensors, as opposed to its charging ports.
 *
 * Added 2026-09-17. The console showed a bin percentage and nothing else — no
 * distances, no per-sensor fault, no A-to-B link — even though the API had been
 * broadcasting all of it. The diagnostic existed only on the kiosk's own /diag
 * page, which is backwards: this console is where a technician looks, and it is
 * reachable from anywhere while /diag needs someone standing at the machine.
 *
 * Two display rules, both learned the hard way on this project:
 *
 *  1. A reading at or above the firmware's no-echo timeout is NOT a distance.
 *     It is ULTRASONIC_MAX_DISTANCE_CM, meaning nothing came back. Printing
 *     "400.0 cm" would read as a four-metre-deep bin.
 *  2. A missing field is shown as missing, never as a plausible default. The
 *     API's own telemetry log printed `fsm=idle entrance=false` for three days
 *     while ESP32-A was sending neither field.
 */

/** At or above this, the number is the firmware's timeout value, not a distance. */
const NO_ECHO_CM = 399.5;

const FAULT_HELP: Record<string, string> = {
  ok: "echo received and timed normally",
  no_echo_start:
    "ECHO never went high — check 5 V at the sensor, ground, and TRIG",
  stuck_high: "ECHO went high and never came back — shorted or mis-wired line",
  high_before_trig: "ECHO was already high before triggering — shorted line",
};

function DistanceRow({
  label,
  cm,
  fault,
}: {
  label: string;
  cm?: number;
  fault?: string;
}) {
  const missing = typeof cm !== "number" || !Number.isFinite(cm);
  const noEcho = !missing && cm >= NO_ECHO_CM;

  const value = missing
    ? "MISSING"
    : noEcho
      ? "no echo"
      : `${cm.toFixed(1)} cm`;
  const color = missing || noEcho ? "dangerRed" : "successLime";

  return (
    <Group gap="xs" justify="space-between" wrap="nowrap">
      <Text c="dimmed" size="xs">
        {label}
      </Text>
      <Group gap={6} wrap="nowrap">
        <Text c={color} ff="var(--font-mono)" fw={700} size="xs">
          {value}
        </Text>
        {fault && fault !== "ok" ? (
          <Tooltip
            label={FAULT_HELP[fault] ?? fault}
            multiline
            withArrow
            w={260}
          >
            <Badge color="dangerRed" size="xs" variant="light">
              {fault}
            </Badge>
          </Tooltip>
        ) : null}
      </Group>
    </Group>
  );
}

export function SensorCard({
  ultrasonic,
  fault,
  sensorLink,
  fsmState,
}: {
  ultrasonic?: UltrasonicReading | null;
  fault?: UltrasonicFault | null;
  sensorLink?: boolean | null;
  fsmState?: string;
}) {
  const us = ultrasonic ?? {};
  const f = fault ?? {};

  return (
    <Card withBorder padding="md" radius="md">
      <Group justify="space-between" mb="sm">
        <Text fw={600} size="sm">
          Sensors
        </Text>
        <Badge
          color={
            sensorLink === true
              ? "successLime"
              : sensorLink === false
                ? "dangerRed"
                : "gray"
          }
          size="sm"
          variant="light"
        >
          {sensorLink === null || sensorLink === undefined
            ? "link unknown"
            : sensorLink
              ? "A↔B link up"
              : "A↔B LINK DOWN"}
        </Badge>
      </Group>

      <Stack gap={6}>
        <DistanceRow cm={us.entrance_cm} fault={f.entrance} label="Entrance" />
        <DistanceRow cm={us.bin_top_cm} fault={f.bin_top} label="Bin top" />
        <DistanceRow cm={us.bin_bot_cm} fault={f.bin_bot} label="Bin bottom" />

        {f.idle_high ? (
          <Group gap="xs" justify="space-between" mt={4} wrap="nowrap">
            <Tooltip
              multiline
              withArrow
              label="Highs seen on each ECHO line with nothing triggered. 0 = a powered sensor holding the line low; all = shorted high; in between = floating, nothing driving it."
              w={280}
            >
              <Text c="dimmed" size="xs" style={{ cursor: "help" }}>
                ECHO idle highs
              </Text>
            </Tooltip>
            <Text c="dimmed" ff="var(--font-mono)" size="xs">
              {f.idle_high}
            </Text>
          </Group>
        ) : null}

        <Group gap="xs" justify="space-between" wrap="nowrap">
          <Text c="dimmed" size="xs">
            Bottle state
          </Text>
          <Text
            c={fsmState ? undefined : "dangerRed"}
            ff="var(--font-mono)"
            size="xs"
          >
            {fsmState ?? "MISSING"}
          </Text>
        </Group>
      </Stack>
    </Card>
  );
}
