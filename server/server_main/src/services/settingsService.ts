import prisma from "../prisma";

export const SETTING_DEFAULTS: Record<string, string> = {
  credit_tier_s_max_ml: "350",
  credit_tier_s_credits: "1",
  credit_tier_m_max_ml: "500",
  credit_tier_m_credits: "2",
  credit_tier_l_credits: "3",
  energy_budget_wh_per_credit: "5",
  base_minutes_per_credit: "10",
  max_charging_seconds: "3600",
  electricity_rate_php_per_kwh: "11.0",

  // Load metering (loadMeteringService.ts), added 2026-09-13. Watts are REAL
  // power measured at the wall, so charger losses are included.
  //
  // OFF by default: nothing is enforced until the sensors are wired and
  // calibrated. Before that the readings are noise, and enforcing on them
  // would reject every phone. Detection is still computed and shown.
  load_enforcement_enabled: "false",
  load_idle_watts: "3",
  // Phone vs power bank overlaps in practice; these are "most likely" bands.
  load_phone_max_watts: "25",
  load_powerbank_max_watts: "50",
  // A 100 W USB-C laptop charger draws ~115 W at the wall at ~88% efficiency.
  load_max_device_watts: "130",
  // Longer than a charger's switch-on inrush, short enough to cut an
  // appliance before it has done much.
  load_reject_after_seconds: "15",
  // A de-energised port reading more than this proves the sensor is wrong.
  sensor_idle_tolerance_watts: "10",
};

let _cache: Record<string, string> | null = null;
let _cacheAt = 0;
const TTL = 30_000;

export async function getSettings(): Promise<Record<string, string>> {
  if (_cache && Date.now() - _cacheAt < TTL) return _cache;
  const rows = await prisma.systemSetting.findMany();
  const result = { ...SETTING_DEFAULTS };
  for (const r of rows) result[r.key] = r.value;
  _cache = result;
  _cacheAt = Date.now();
  return result;
}

export function n(settings: Record<string, string>, key: string): number {
  return parseFloat(settings[key] ?? SETTING_DEFAULTS[key] ?? "0");
}

export function invalidateSettingsCache(): void {
  _cache = null;
}
