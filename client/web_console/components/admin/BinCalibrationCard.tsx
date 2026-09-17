"use client";

import type { SseEvent } from "@/lib/api";

import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Group,
  NumberInput,
  Stack,
  Text,
} from "@mantine/core";

import { openAdminSSE } from "@/lib/api";

/**
 * Bin level calibration, with the live reading beside the numbers.
 *
 * Added 2026-09-17. The four bin settings existed on the server from the
 * moment bin level became server-derived, and nothing in the console exposed
 * them - so once the ultrasonics were fixed there would have been no way to
 * calibrate the bin at all short of editing the database.
 *
 * Calibrating by typing numbers is error-prone, so this shows what the top
 * sensor is reading RIGHT NOW and captures it with one press: empty the bin,
 * press "Use as empty"; fill it to where it should stop, press "Use as full".
 * Neither button works on a no-echo reading - capturing the 400 cm timeout
 * constant as "empty" is precisely the mistake this whole feature exists to
 * prevent.
 *
 * Nothing here is saved until the page's Save button is pressed, same as every
 * other setting.
 */

/** At or above this the firmware is reporting its no-echo timeout, not a distance. */
const NO_ECHO_CM = 399.5;

type Key =
  | "bin_empty_cm"
  | "bin_full_cm"
  | "bin_almost_full_pct"
  | "bin_full_pct";

function Row({
  label,
  sub,
  value,
  unit,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  sub: string;
  value: string;
  unit: string;
  min: number;
  max?: number;
  step: number;
  onChange: (v: string) => void;
}) {
  return (
    <Group justify="space-between" py="sm" wrap="nowrap">
      <div>
        <Text fw={500} size="sm">
          {label}
        </Text>
        <Text c="dimmed" size="xs">
          {sub}
        </Text>
      </div>
      <NumberInput
        max={max}
        min={min}
        rightSection={
          <Text c="dimmed" pr={4} size="xs">
            {unit}
          </Text>
        }
        step={step}
        value={value === "" ? "" : Number(value)}
        w={120}
        onChange={(v) => onChange(v === "" ? "" : String(v))}
      />
    </Group>
  );
}

export function BinCalibrationCard({
  values,
  onChange,
}: {
  values: Record<Key, string>;
  onChange: (key: Key, value: string) => void;
}) {
  // Latest bin-top distance from any kiosk, and when it arrived.
  const [liveCm, setLiveCm] = useState<number | null>(null);
  const [liveAt, setLiveAt] = useState<number>(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const close = openAdminSSE((ev: SseEvent) => {
      const cm = ev.ultrasonic?.bin_top_cm;

      if (typeof cm === "number" && Number.isFinite(cm)) {
        setLiveCm(cm);
        setLiveAt(Date.now());
      }
    });
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      close();
      clearInterval(tick);
    };
  }, []);

  const stale = liveAt === 0 || now - liveAt > 15_000;
  const noEcho = liveCm !== null && liveCm >= NO_ECHO_CM;
  const usable = liveCm !== null && !noEcho && !stale;

  const empty = Number(values.bin_empty_cm);
  const full = Number(values.bin_full_cm);
  const almost = Number(values.bin_almost_full_pct);
  const cutoff = Number(values.bin_full_pct);

  // The same rules the server enforces (binLevelService.ts), shown before
  // saving instead of discovered afterwards as a "—" on every gauge.
  const problems: string[] = [];

  if (!(empty > 0) || !(full > 0)) {
    problems.push("Both distances must be greater than zero.");
  } else if (full >= empty) {
    problems.push(
      "“Full” must be the SMALLER distance — the pile rises toward the sensor. " +
        "As entered, every kiosk would show the bin level as not set up.",
    );
  }
  if (!(almost > 0 && almost < 100) || !(cutoff > 0 && cutoff <= 100)) {
    problems.push("Thresholds must be between 1 and 100%.");
  } else if (almost >= cutoff) {
    problems.push(
      "The warning threshold must be below the cutoff, or the warning would never show.",
    );
  }

  let liveLabel: React.ReactNode;

  if (liveCm === null) {
    liveLabel = (
      <Text c="dimmed" size="sm">
        waiting for a reading…
      </Text>
    );
  } else if (noEcho) {
    liveLabel = (
      <Badge color="dangerRed" variant="light">
        no echo — sensor not responding
      </Badge>
    );
  } else {
    liveLabel = (
      <Text ff="var(--font-mono)" fw={700} size="lg">
        {liveCm.toFixed(1)} cm
      </Text>
    );
  }

  return (
    <Card withBorder p="lg" radius="md">
      <Text fw={700} size="sm">
        Bin Level
      </Text>
      <Text c="dimmed" mb="xs" size="xs">
        The bin percentage is worked out on the server from the top ultrasonic
        sensor&apos;s distance. Tell it what distance means empty and what means
        full. To calibrate: empty the bin and press <b>Use as empty</b>, then
        fill it to where it should stop and press <b>Use as full</b>. Then Save.
      </Text>

      <Card
        withBorder
        bg="var(--mantine-color-default-hover)"
        mb="sm"
        p="sm"
        radius="sm"
      >
        <Group justify="space-between" wrap="nowrap">
          <Stack gap={2}>
            <Text c="dimmed" size="xs">
              Bin-top sensor, live
            </Text>
            {liveLabel}
            {stale && liveCm !== null ? (
              <Text c="dimmed" size="xs">
                no update for over 15 s
              </Text>
            ) : null}
          </Stack>
          <Group gap="xs" wrap="nowrap">
            <Button
              disabled={!usable}
              size="xs"
              variant="light"
              onClick={() =>
                liveCm !== null && onChange("bin_empty_cm", liveCm.toFixed(1))
              }
            >
              Use as empty
            </Button>
            <Button
              disabled={!usable}
              size="xs"
              variant="light"
              onClick={() =>
                liveCm !== null && onChange("bin_full_cm", liveCm.toFixed(1))
              }
            >
              Use as full
            </Button>
          </Group>
        </Group>
        {noEcho ? (
          <Text c="dimmed" mt={6} size="xs">
            Capture is disabled: 400 cm is the firmware&apos;s no-echo value,
            not a distance. Saving it as &ldquo;empty&rdquo; would make every
            reading look like an empty bin.
          </Text>
        ) : null}
      </Card>

      <Divider />
      <Row
        label="Empty distance"
        min={1}
        step={0.5}
        sub="Top sensor reading with the bin EMPTY"
        unit="cm"
        value={values.bin_empty_cm}
        onChange={(v) => onChange("bin_empty_cm", v)}
      />
      <Divider />
      <Row
        label="Full distance"
        min={1}
        step={0.5}
        sub="Top sensor reading at the fill line — must be smaller than empty"
        unit="cm"
        value={values.bin_full_cm}
        onChange={(v) => onChange("bin_full_cm", v)}
      />
      <Divider />
      <Row
        label="Nearly-full warning"
        max={99}
        min={1}
        step={1}
        sub="The kiosk shows the amber “nearly full” banner from here"
        unit="%"
        value={values.bin_almost_full_pct}
        onChange={(v) => onChange("bin_almost_full_pct", v)}
      />
      <Divider />
      <Row
        label="Full cutoff"
        max={100}
        min={1}
        step={1}
        sub="Deposits are refused from here"
        unit="%"
        value={values.bin_full_pct}
        onChange={(v) => onChange("bin_full_pct", v)}
      />

      {problems.length > 0 ? (
        <Alert
          color="warningAmber"
          mt="sm"
          title="Check these before saving"
          variant="light"
        >
          <Stack gap={4}>
            {problems.map((p) => (
              <Text key={p} size="xs">
                {p}
              </Text>
            ))}
          </Stack>
        </Alert>
      ) : null}
    </Card>
  );
}
