/**
 * The conveyor's timings and speeds, editable from the admin console.
 *
 * This file is a LEAF on purpose (no imports): settingsService.ts needs the
 * defaults, and conveyorConfigService.ts needs settingsService.
 *
 * They used to be compile-time constants in the controller's firmware, so
 * changing "how long the belt waits for the bin" meant a reflash of a board
 * bolted inside the kiosk. Now the server holds them as settings and pushes
 * them to ESP32-A as a `set_conveyor_config` command: on every change, and on
 * every boot of the board (a rebooted board forgets them, because the firmware
 * keeps them in RAM on purpose - see bottle_fsm.c).
 *
 * The ranges below are enforced twice: here, so the admin gets a sentence
 * saying what is wrong, and in the firmware, which clamps whatever arrives so
 * that a bad value can never stall the belt or run it forever. The two tables
 * must agree; the firmware's is `bottle_fsm_set_config()`.
 */

export type ConveyorGroup = "scanning" | "accepted" | "rejected" | "speeds";

export interface ConveyorField {
  /** Short key; also the board's JSON key. */
  id: string;
  /** SystemSetting key. */
  setting: string;
  group: ConveyorGroup;
  label: string;
  help: string;
  unit: "ms" | "s" | "%";
  min: number;
  max: number;
  def: number;
}

export const CONVEYOR_FIELDS: ConveyorField[] = [
  {
    id: "scan_ms",
    setting: "conv_scan_interval_ms",
    group: "scanning",
    label: "Time between camera stops",
    help: "While a bottle is being scanned, the belt pushes it a little and then stops so the camera sees it still. This is the time from one push to the next.",
    unit: "ms",
    min: 1000,
    max: 10000,
    def: 2000,
  },
  {
    id: "nudge_ms",
    setting: "conv_nudge_ms",
    group: "scanning",
    label: "Belt move when a bottle arrives",
    help: "When a bottle reaches the slot the belt moves it forward ONCE for this long, then stops and waits for the AI. Default 500 ms (half a second). Since firmware 5.13.0 the belt no longer repeats the push; the time-between-stops setting above is not used.",
    unit: "ms",
    min: 100,
    max: 2000,
    def: 500,
  },
  {
    id: "scan_timeout_s",
    setting: "conv_scan_timeout_s",
    group: "scanning",
    label: "Give up scanning after",
    help: "If no verdict arrives in this time (the scanner is down, the browser crashed, nobody is at the kiosk), the belt gives the bottle back.",
    unit: "s",
    min: 10,
    max: 300,
    def: 60,
  },
  {
    id: "bin_ms",
    setting: "conv_bin_timeout_ms",
    group: "accepted",
    label: "Wait for the bottle to land",
    help: "After a bottle is accepted the belt runs fast and the bin sensors watch for it to fall. This is how long they watch before calling it a miss.",
    unit: "ms",
    min: 2000,
    max: 30000,
    def: 8000,
  },
  {
    id: "recheck_ms",
    setting: "conv_bin_recheck_ms",
    group: "accepted",
    label: "Second look after a miss",
    help: "If the bin sensors saw nothing in that time, they look again for this long before the deposit is refused. 0 turns the second look off.",
    unit: "ms",
    min: 0,
    max: 10000,
    def: 4000,
  },
  {
    id: "settle_ms",
    setting: "conv_settle_ms",
    group: "accepted",
    label: "Pause before the next bottle",
    help: "After the verdict is sent, the time the belt waits before it will take another bottle.",
    unit: "ms",
    min: 200,
    max: 5000,
    def: 1000,
  },
  {
    id: "reject_ms",
    setting: "conv_reject_timeout_ms",
    group: "rejected",
    label: "Longest time to give a bottle back",
    help: "A rejected bottle is carried back out until the slot sensor sees it has left. This is the longest the belt will run backwards trying; it normally stops sooner.",
    unit: "ms",
    min: 2000,
    max: 60000,
    def: 10000,
  },
  {
    id: "spd_scan",
    setting: "conv_speed_scan",
    group: "speeds",
    label: "Scanning speed",
    help: "Belt power while a bottle is moved in steps in front of the camera.",
    unit: "%",
    min: 20,
    max: 100,
    def: 100,
  },
  {
    id: "spd_fast",
    setting: "conv_speed_fast",
    group: "speeds",
    label: "Dropping speed",
    help: "Belt power while an accepted bottle is carried to the bin.",
    unit: "%",
    min: 20,
    max: 100,
    def: 100,
  },
  {
    id: "spd_rev",
    setting: "conv_speed_reverse",
    group: "speeds",
    label: "Giving-back speed",
    help: "Belt power while a rejected bottle is carried back out.",
    unit: "%",
    min: 20,
    max: 100,
    def: 100,
  },
  {
    id: "spd_ds",
    setting: "conv_speed_dataset",
    group: "speeds",
    label: "Dataset gathering speed",
    help: "Belt power while the kiosk is gathering a dataset. Slower gives the camera more frames of each bottle.",
    unit: "%",
    min: 20,
    max: 100,
    def: 60,
  },
];

/** The defaults, merged into SETTING_DEFAULTS. */
export const CONVEYOR_DEFAULTS: Record<string, string> = Object.fromEntries(
  CONVEYOR_FIELDS.map((f) => [f.setting, String(f.def)]),
);

/** Time the camera is guaranteed to see a still bottle after each push. */
export const MIN_STILL_MS = 500;

export type ConveyorValues = Record<string, number>;

/** Values by field id, from the settings table (or the defaults). */
export function conveyorValuesFrom(
  settings: Record<string, string>,
): ConveyorValues {
  const out: ConveyorValues = {};

  for (const f of CONVEYOR_FIELDS) {
    const raw = parseFloat(settings[f.setting] ?? "");

    out[f.id] = Number.isFinite(raw) ? raw : f.def;
  }

  return out;
}

/**
 * Check a full or partial set of values. Returns one plain sentence per
 * problem, keyed by field id ("_" for a rule that spans fields); an empty
 * object means the values are fine.
 */
export function validateConveyor(
  values: Record<string, unknown>,
  current: ConveyorValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const merged: ConveyorValues = { ...current };

  for (const [id, v] of Object.entries(values)) {
    const f = CONVEYOR_FIELDS.find((x) => x.id === id);

    if (!f) {
      errors[id] = "That is not a conveyor setting.";
      continue;
    }
    if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v)) {
      errors[id] = `${f.label} must be a whole number.`;
      continue;
    }
    if (v < f.min || v > f.max) {
      errors[id] =
        `${f.label} must be between ${f.min} and ${f.max} ${f.unit}.`;
      continue;
    }
    merged[id] = v;
  }

  if (
    !errors.nudge_ms &&
    !errors.scan_ms &&
    merged.nudge_ms > merged.scan_ms - MIN_STILL_MS
  ) {
    errors._ =
      `The belt push (${merged.nudge_ms} ms) leaves less than ${MIN_STILL_MS} ms ` +
      `of still time in a ${merged.scan_ms} ms interval. Shorten the push or lengthen the interval.`;
  }

  return errors;
}

/**
 * How long the kiosk screen should wait for a bin verdict before it gives up
 * on the board. It must outlast the board's own worst case, so the board's
 * verdict ("not detected") wins over the screen's fallback: command delivery
 * (the bridge polls about every 2 s), the wait for the bin, the second look,
 * the settle pause and one telemetry cycle. The kiosk used to hard-code 18 s,
 * which is this formula at the factory defaults; now it follows the settings.
 */
export function binWaitMs(v: ConveyorValues): number {
  return v.bin_ms + v.recheck_ms + v.settle_ms + 5000;
}

/** The board's JSON payload for `set_conveyor_config`. */
export function boardPayload(v: ConveyorValues): Record<string, number> {
  const out: Record<string, number> = {};

  for (const f of CONVEYOR_FIELDS) out[f.id] = v[f.id];

  return out;
}
