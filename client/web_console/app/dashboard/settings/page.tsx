"use client";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Divider,
  Group,
  NumberInput,
  Skeleton,
  Stack,
  Switch,
  Text,
} from "@mantine/core";

import { addToast } from "@/lib/toast";
import { admin } from "@/lib/api";
import { useRefocusGuard } from "@/lib/useRefocusGuard";
import { BinCalibrationCard } from "@/components/admin/BinCalibrationCard";
import { PageBody, PageHeader } from "@/components/admin/PageHeader";
import { EmptyScene } from "@/components/admin/primitives";

type Settings = {
  credit_tier_s_max_ml: string;
  credit_tier_s_credits: string;
  credit_tier_m_max_ml: string;
  credit_tier_m_credits: string;
  credit_tier_l_credits: string;
  energy_budget_wh_per_credit: string;
  base_minutes_per_credit: string;
  max_charging_seconds: string;
  electricity_rate_php_per_kwh: string;
  load_enforcement_enabled: string;
  load_idle_watts: string;
  load_phone_max_watts: string;
  load_powerbank_max_watts: string;
  load_max_device_watts: string;
  load_reject_after_seconds: string;
  sensor_idle_tolerance_watts: string;
  calib_voltage_mult_p1: string;
  calib_voltage_mult_p2: string;
  calib_voltage_mult_p3: string;
  calib_voltage_mult_p4: string;
  calib_current_mult_p1: string;
  calib_current_mult_p2: string;
  calib_current_mult_p3: string;
  calib_current_mult_p4: string;
  calib_phase_deg_p1: string;
  calib_phase_deg_p2: string;
  calib_phase_deg_p3: string;
  calib_phase_deg_p4: string;
  welded_relay_amps: string;
  bin_empty_cm: string;
  bin_full_cm: string;
  bin_almost_full_pct: string;
  bin_full_pct: string;
};

const DEFAULTS: Settings = {
  credit_tier_s_max_ml: "350",
  credit_tier_s_credits: "1",
  credit_tier_m_max_ml: "500",
  credit_tier_m_credits: "2",
  credit_tier_l_credits: "3",
  energy_budget_wh_per_credit: "5",
  base_minutes_per_credit: "10",
  max_charging_seconds: "3600",
  electricity_rate_php_per_kwh: "11.0",
  // Mirrors SETTING_DEFAULTS in server settingsService.ts.
  load_enforcement_enabled: "false",
  load_idle_watts: "3",
  load_phone_max_watts: "25",
  load_powerbank_max_watts: "50",
  load_max_device_watts: "130",
  load_reject_after_seconds: "15",
  sensor_idle_tolerance_watts: "10",
  // Set 2026-09-13 from a 238 V meter reading at each socket, relay CLOSED.
  calib_voltage_mult_p1: "4.04",
  calib_voltage_mult_p2: "5.11",
  calib_voltage_mult_p3: "6.36",
  calib_voltage_mult_p4: "5.21",
  calib_current_mult_p1: "1",
  calib_current_mult_p2: "1",
  calib_current_mult_p3: "1",
  calib_current_mult_p4: "1",
  calib_phase_deg_p1: "151.5",
  calib_phase_deg_p2: "155.0",
  calib_phase_deg_p3: "153.6",
  calib_phase_deg_p4: "154.4",
  welded_relay_amps: "0.3",
  // Mirrors settingsService.ts. The two distances are UNMEASURED placeholders
  // until someone calibrates with the card below.
  bin_empty_cm: "60",
  bin_full_cm: "12",
  bin_almost_full_pct: "80",
  bin_full_pct: "95",
};

function SettingRow({
  label,
  sub,
  value,
  onChange,
  unit,
  min,
  step,
}: {
  label: string;
  sub: string;
  value: string;
  onChange: (v: string) => void;
  unit: string;
  min: number;
  step: number;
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
        min={min}
        rightSection={
          <Text c="dimmed" pr={4} size="xs">
            {unit}
          </Text>
        }
        rightSectionWidth={44}
        step={step}
        value={value}
        w={110}
        onChange={(v) => onChange(String(v))}
      />
    </Group>
  );
}

export default function SettingsPage() {
  // `null` = we don't know the real values yet (still loading, or the load
  // failed) - the form only ever shows DEFAULTS once a real load has
  // succeeded, so "Save" can never silently overwrite real settings with
  // placeholders an admin never saw as placeholders.
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const retryRef = useRef<HTMLButtonElement>(null);
  const { armIfFocused, landIfStranded } = useRefocusGuard();

  const load = () => {
    setLoading(true);
    setFailed(false);
    admin
      .settings()
      .then((s) => setSettings({ ...DEFAULTS, ...(s as Partial<Settings>) }))
      .catch(() => {
        setFailed(true);
        addToast({
          title: "Failed to load settings",
          description: "Could not fetch settings from server.",
          color: "danger",
        });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!loading) landIfStranded();
  }, [loading]);

  const retry = () => {
    armIfFocused(retryRef.current);
    load();
  };

  const set = (key: keyof Settings, val: string) =>
    setSettings((prev) => (prev ? { ...prev, [key]: val } : prev));

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await admin.saveSettings(
        settings as Record<string, string>,
      );

      setSettings({ ...DEFAULTS, ...(updated as Partial<Settings>) });
      addToast({
        title: "Settings saved",
        description: "All changes have been applied.",
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "Save failed",
        description: (e as Error).message ?? "Could not save settings.",
        color: "danger",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        description="System configuration and credit tiers"
        title="Settings"
      />
      <PageBody>
        {failed && settings === null ? (
          <EmptyScene
            action={
              <Button ref={retryRef} onClick={retry}>
                Try again
              </Button>
            }
            title="We couldn't reach settings."
          >
            The server didn&apos;t answer. Try again in a moment.
          </EmptyScene>
        ) : settings === null ? (
          <Skeleton height={480} maw={640} radius="lg" />
        ) : (
          <Stack gap="md" maw={640}>
            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Credit Tiers (by volume)
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                Credits awarded when a bottle is deposited, based on volume.
              </Text>
              <Divider />
              <SettingRow
                label={`Small bottle (≤${settings.credit_tier_s_max_ml}ml)`}
                min={1}
                step={1}
                sub="Credits per deposit"
                unit="cr"
                value={settings.credit_tier_s_credits}
                onChange={(v) => set("credit_tier_s_credits", v)}
              />
              <Divider />
              <SettingRow
                label={`Medium bottle (${settings.credit_tier_s_max_ml}–${settings.credit_tier_m_max_ml}ml)`}
                min={1}
                step={1}
                sub="Credits per deposit"
                unit="cr"
                value={settings.credit_tier_m_credits}
                onChange={(v) => set("credit_tier_m_credits", v)}
              />
              <Divider />
              <SettingRow
                label={`Large bottle (>${settings.credit_tier_m_max_ml}ml)`}
                min={1}
                step={1}
                sub="Credits per deposit"
                unit="cr"
                value={settings.credit_tier_l_credits}
                onChange={(v) => set("credit_tier_l_credits", v)}
              />
            </Card>

            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Volume Thresholds (ml)
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                Define where S/M/L boundaries fall.
              </Text>
              <Divider />
              <SettingRow
                label="S/M boundary"
                min={100}
                step={50}
                sub="Max ml for Small"
                unit="ml"
                value={settings.credit_tier_s_max_ml}
                onChange={(v) => set("credit_tier_s_max_ml", v)}
              />
              <Divider />
              <SettingRow
                label="M/L boundary"
                min={200}
                step={50}
                sub="Max ml for Medium"
                unit="ml"
                value={settings.credit_tier_m_max_ml}
                onChange={(v) => set("credit_tier_m_max_ml", v)}
              />
            </Card>

            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Charging Settings
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                Controls how long each credit lasts and energy budget per
                credit.
              </Text>
              <Divider />
              <SettingRow
                label="Energy budget per credit"
                min={1}
                step={0.5}
                sub="A session ends once this much energy is used (when load limits are enforced) - bigger devices use credits faster"
                unit="Wh"
                value={settings.energy_budget_wh_per_credit}
                onChange={(v) => set("energy_budget_wh_per_credit", v)}
              />
              <Divider />
              <SettingRow
                label="Base minutes per credit"
                min={1}
                step={1}
                sub="Time allowance per credit; the session ends at whichever runs out first"
                unit="min"
                value={settings.base_minutes_per_credit}
                onChange={(v) => set("base_minutes_per_credit", v)}
              />
              <Divider />
              <SettingRow
                label="Max charging duration"
                min={60}
                step={60}
                sub="Hard cap regardless of credits"
                unit="sec"
                value={settings.max_charging_seconds}
                onChange={(v) => set("max_charging_seconds", v)}
              />
            </Card>

            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Sensor Calibration (per port)
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                Multiplies what the firmware reports. Each port needs its own
                factor because every voltage module has its own gain pot. To
                recalibrate: energise the port, measure the socket with a meter,
                and set the factor to meter ÷ reading. Measure with the relay
                CLOSED — an open relay leaves the socket floating and the sensor
                shows stray pickup, not a real voltage.
              </Text>
              <Divider />
              {([1, 2, 3, 4] as const).map((n) => (
                <div key={`v${n}`}>
                  <SettingRow
                    label={`Port ${n} voltage`}
                    min={0.1}
                    step={0.01}
                    sub="meter volts ÷ reported volts"
                    unit="×"
                    value={
                      settings[`calib_voltage_mult_p${n}` as keyof Settings]
                    }
                    onChange={(v) =>
                      set(`calib_voltage_mult_p${n}` as keyof Settings, v)
                    }
                  />
                  <Divider />
                </div>
              ))}
              {([1, 2, 3, 4] as const).map((n) => (
                <div key={`c${n}`}>
                  <SettingRow
                    label={`Port ${n} current`}
                    min={0.1}
                    step={0.01}
                    sub="Uncalibrated until a load above the sensor's ~0.13 A noise floor is measured"
                    unit="×"
                    value={
                      settings[`calib_current_mult_p${n}` as keyof Settings]
                    }
                    onChange={(v) =>
                      set(`calib_current_mult_p${n}` as keyof Settings, v)
                    }
                  />
                  <Divider />
                </div>
              ))}
              {([1, 2, 3, 4] as const).map((n) => (
                <div key={`ph${n}`}>
                  <SettingRow
                    label={`Port ${n} phase correction`}
                    min={-180}
                    step={0.5}
                    sub="Cancels the sensors' fixed phase error. Calibrate with a soldering iron plugged in and the relay closed"
                    unit="°"
                    value={settings[`calib_phase_deg_p${n}` as keyof Settings]}
                    onChange={(v) =>
                      set(`calib_phase_deg_p${n}` as keyof Settings, v)
                    }
                  />
                  <Divider />
                </div>
              ))}
              <SettingRow
                label="Welded-relay alarm"
                min={0.15}
                step={0.05}
                sub="Current above this with the relay OPEN flags the port — the socket may be live when it should be off"
                unit="A"
                value={settings.welded_relay_amps}
                onChange={(v) => set("welded_relay_amps", v)}
              />
            </Card>

            <BinCalibrationCard
              values={{
                bin_empty_cm: settings.bin_empty_cm,
                bin_full_cm: settings.bin_full_cm,
                bin_almost_full_pct: settings.bin_almost_full_pct,
                bin_full_pct: settings.bin_full_pct,
              }}
              onChange={(k, v) => set(k, v)}
            />

            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Device Detection &amp; Load Limits
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                The kiosk is for phones, power banks and laptops. Detection is
                by measured wall power, so phone and power bank bands overlap.
                The 15 A overcurrent trip on the charging board is separate
                wiring protection and is not affected by anything here.
              </Text>
              <Divider />
              <Group justify="space-between" py="sm" wrap="nowrap">
                <div>
                  <Text fw={500} size="sm">
                    Enforce load limits
                  </Text>
                  <Text c="dimmed" size="xs">
                    Cut unsupported devices and bill by energy. Leave OFF until
                    the sensors are wired and calibrated - on uncalibrated
                    readings this would reject every phone.
                  </Text>
                </div>
                <Switch
                  checked={settings.load_enforcement_enabled === "true"}
                  color="dangerRed"
                  onChange={(e) =>
                    set(
                      "load_enforcement_enabled",
                      e.currentTarget.checked ? "true" : "false",
                    )
                  }
                />
              </Group>
              <Divider />
              <SettingRow
                label="Phone / small device up to"
                min={1}
                step={1}
                sub="Wall watts; above the idle threshold"
                unit="W"
                value={settings.load_phone_max_watts}
                onChange={(v) => set("load_phone_max_watts", v)}
              />
              <Divider />
              <SettingRow
                label="Power bank / fast-charge up to"
                min={1}
                step={1}
                sub="Above this is treated as a laptop"
                unit="W"
                value={settings.load_powerbank_max_watts}
                onChange={(v) => set("load_powerbank_max_watts", v)}
              />
              <Divider />
              <SettingRow
                label="Maximum allowed device"
                min={10}
                step={5}
                sub="Above this is unsupported and the port is cut (credits refunded)"
                unit="W"
                value={settings.load_max_device_watts}
                onChange={(v) => set("load_max_device_watts", v)}
              />
              <Divider />
              <SettingRow
                label="Cut after sustained over-limit"
                min={5}
                step={5}
                sub="Longer than a charger's switch-on surge"
                unit="sec"
                value={settings.load_reject_after_seconds}
                onChange={(v) => set("load_reject_after_seconds", v)}
              />
              <Divider />
              <SettingRow
                label="Idle threshold"
                min={0}
                step={0.5}
                sub="Below this nothing is drawing (or the battery is full)"
                unit="W"
                value={settings.load_idle_watts}
                onChange={(v) => set("load_idle_watts", v)}
              />
              <Divider />
              <SettingRow
                label="Sensor trust tolerance"
                min={0}
                step={1}
                sub="A switched-off port reading more than this means the sensor is wrong"
                unit="W"
                value={settings.sensor_idle_tolerance_watts}
                onChange={(v) => set("sensor_idle_tolerance_watts", v)}
              />
            </Card>

            <Card withBorder p="lg" radius="md">
              <Text fw={700} size="sm">
                Economics
              </Text>
              <Text c="dimmed" mb="xs" size="xs">
                Used to calculate gain/loss in analytics.
              </Text>
              <Divider />
              <SettingRow
                label="Electricity rate"
                min={1}
                step={0.1}
                sub="Meralco / local utility rate"
                unit="₱/kWh"
                value={settings.electricity_rate_php_per_kwh}
                onChange={(v) => set("electricity_rate_php_per_kwh", v)}
              />
            </Card>

            <Button
              color="ecoGreen"
              loading={saving}
              size="md"
              onClick={handleSave}
            >
              Save Settings
            </Button>
          </Stack>
        )}
      </PageBody>
    </>
  );
}
