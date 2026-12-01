import prisma from "../prisma";
import { CONVEYOR_DEFAULTS } from "./conveyorFields";

export const SETTING_DEFAULTS: Record<string, string> = {
  // ── Bottle -> points (thesis Table 2.3, user 2026-10-01) ──────────────────
  // One point is one minute of charging. A bottle earns the row of the
  // LARGEST size it reaches: the AI also reports 296/330 mL (-> the 237 row)
  // and 900 mL (-> the 350 row), which the table does not list, and rounding
  // down never pays more than the table says. Table 2.3 was revised
  // 2026-10-30: the Medium row now starts at 350 mL (350-500 -> 3 points), and
  // the t27 detector has a 350ml class of its own.
  // `grams` is a typical empty PET weight for that size, used only to estimate
  // recycling revenue in the analytics. Sources: 500 mL 8-12 g, 1 L 20-24 g,
  // 1.5 L 29-33 g, 2 L 42-52 g; 190/237 mL estimated from the same curve.
  // Weigh real bottles from the bin to replace them.
  credit_t1_min_ml: "190",
  credit_t1_points: "0.5",
  credit_t1_grams: "8",
  credit_t2_min_ml: "237",
  credit_t2_points: "1",
  credit_t2_grams: "11",
  credit_t3_min_ml: "350",
  credit_t3_points: "3",
  credit_t3_grams: "12",
  credit_t4_min_ml: "1000",
  credit_t4_points: "5",
  credit_t4_grams: "22",
  credit_t5_min_ml: "1500",
  credit_t5_points: "8",
  credit_t5_grams: "31",
  credit_t6_min_ml: "2000",
  credit_t6_points: "10",
  credit_t6_grams: "47",

  // ── Charging ──────────────────────────────────────────────────────────────
  base_minutes_per_credit: "1",
  max_charging_seconds: "3600",
  // Power-based rate: a point lasts one minute up to the reference draw, and
  // proportionally less above it (30 W = 2 points a minute). Measured at the
  // wall: 15 W covers a standard 5 V 2 A charger plus its losses, about
  // 0.07 A at 220 V. OFF until the current sensors are calibrated against a
  // known load: an uncalibrated sensor would bill a phone at the wrong rate.
  power_rate_enabled: "false",
  power_rate_reference_watts: "15",

  // ── Economics (analytics only) ────────────────────────────────────────────
  electricity_rate_php_per_kwh: "18",
  pet_price_php_per_kg: "20",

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

  // ── Per-port sensor calibration (services/calibrationService.ts) ──────────
  // Multipliers applied to what the firmware reports, added 2026-09-13.
  //
  // PER-PORT, not global, because every ZMPT101B module has its own gain pot:
  // with the same 238 V mains on all four sockets, ports 1-3 reported 58.9,
  // 46.6 and 37.4 V. A single VOLTAGE_SCALE cannot be right for all of them.
  //
  // Server-side rather than in the firmware, so recalibrating is a Settings
  // edit, not a reflash of a board bolted inside the kiosk.
  //
  // Voltage set 2026-09-13 from a meter reading of 238 V at each socket, taken
  // with the relay CLOSED - an open relay leaves the socket floating and the
  // sensor reads stray pickup (~34 V), which is not a real measurement.
  // Port 4 read ~20 mV at first - its module was powered (normal 2212 mV bias)
  // but its gain pot was wound all the way down, so no AC signal came through.
  // Turning the pot up fixed it; first set to 238 / 47.47 = 5.01, then refined
  // to 5.21 by TRANSFER calibration: in one screenshot ports 1-3 (meter-
  // calibrated) read a mean 237.3 V while port 4 read 228.0 on the same mains.
  calib_voltage_mult_p1: "4.04",
  calib_voltage_mult_p2: "5.11",
  calib_voltage_mult_p3: "6.36",
  calib_voltage_mult_p4: "5.21",
  // Current is UNCALIBRATED: no load large enough to clear the ACS712-20A
  // noise floor (~0.13 A, about 30 W at 238 V) has been measured yet.
  calib_current_mult_p1: "1",
  calib_current_mult_p2: "1",
  calib_current_mult_p3: "1",
  calib_current_mult_p4: "1",
  // Sensor phase correction, degrees, per port. Rotates the (in-phase,
  // quadrature) pair the firmware reports, cancelling a FIXED sensor phase
  // error - the current sensors' orientation plus the ZMPT filter's lag -
  // without touching the load's own power factor. A scalar could not: a phone
  // charger draws current out of phase by its own amount, and scaling would
  // corrupt that.
  // Calibrate with a RESISTIVE load (a soldering iron, PF = 1): the correct
  // angle is -atan2(q, p) in degrees, which is what makes its power read
  // +V x A instead of the measured -0.5 x V x A.
  // Measured 2026-09-13 with a soldering iron, using only samples respecting
  // |p + jq| <= Vrms*Irms. All four within a few degrees of each other, which
  // is what a systematic sensor error looks like (current sensors fitted the
  // same way round, ~180 deg, plus ~26 deg of ZMPT filter lag).
  calib_phase_deg_p1: "151.5",
  calib_phase_deg_p2: "155.0",
  calib_phase_deg_p3: "153.6",
  calib_phase_deg_p4: "154.4",
  // Current on a port whose relay is OPEN means the contacts may be welded
  // shut. Above the ~0.13 A sensor noise floor, below anything real.
  welded_relay_amps: "0.3",

  // ── Bin fill level ────────────────────────────────────────────────────────
  // Derived on the server from ESP32-A's raw ultrasonic distances, not on the
  // board, so re-measuring the bin is a settings change rather than a reflash
  // (the same reason the calibration multipliers above live here).
  //
  // PLACEHOLDERS - these two have NOT been measured against the real bin yet.
  // Take them with the bin empty and with it full, from the top sensor.
  bin_empty_cm: "60",
  bin_full_cm: "12",
  // Since 2026-10-15 the two bin sensors face SIDEWAYS at different heights
  // ("side"); "down" is the old single downward sensor above. In side mode each
  // sensor is a level switch: it reads about its wall distance until the pile
  // reaches its height, then something nearer. Walls measured empty: 38.2/37.9.
  bin_sensor_mode: "side",
  bin_top_wall_cm: "38",
  bin_bot_wall_cm: "38",
  bin_block_margin_cm: "5",
  bin_top_height_pct: "95",
  bin_bot_height_pct: "50",
  // A reading at or above this is the firmware's no-echo timeout value
  // (ULTRASONIC_MAX_DISTANCE_CM), not a distance. Must match the firmware.
  ultrasonic_max_cm: "400",
  // The kiosk warns from here, and refuses deposits from the second one.
  bin_almost_full_pct: "80",
  bin_full_pct: "95",

  // ── Conveyor timings and speeds (services/conveyorFields.ts) ───────────────
  // Pushed to ESP32-A on every change and on every boot of the board.
  ...CONVEYOR_DEFAULTS,

  // ── Dataset gathering (services/datasetService.ts) ─────────────────────────
  // Frames per second pulled out of the recorded video.
  dataset_fps: "2",
  // The kiosk starts a new video file this often. Each file is complete and
  // playable by itself, so one lost file never costs the whole run.
  dataset_segment_s: "600",
  // A session stops by itself after this long: the belt and the disk are finite
  // and a forgotten session would run all night.
  dataset_max_minutes: "180",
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
