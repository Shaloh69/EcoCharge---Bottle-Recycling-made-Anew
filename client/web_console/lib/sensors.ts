/**
 * Reading an ultrasonic sensor honestly (brief 16 §11).
 *
 * Every screen used to decide "no echo" from the DISTANCE (>= 399.5 cm). But the
 * firmware only returns 400.0 on failure: a successful echo is not capped, and the
 * 30 ms timeout allows real readings up to about 514 cm. Seen live 2026-09-19
 * 18:19: a genuine `entrance_cm=483.2` with `fault=ok`, which the old rule would
 * have shown as "no echo".
 *
 * So the per-sensor `fault` field that telemetry already carries decides, and the
 * distance is only a fallback when that field is missing (older firmware, a
 * dropped field) - and then the verdict says it fell back.
 */

/** At or above this, a bare number is the firmware's timeout constant, not a distance. */
export const NO_ECHO_CM = 399.5;

/** What each firmware fault reason means, for the person holding a multimeter. */
export const FAULT_HELP: Record<string, string> = {
  ok: "An echo came back and was timed normally.",
  no_echo_start:
    "ECHO never went high. Check 5 V at the sensor, its ground, and the TRIG line.",
  stuck_high:
    "ECHO went high and never came back. A shorted or mis-wired line.",
  high_before_trig: "ECHO was already high before the trigger. A shorted line.",
};

export type SensorVerdict = {
  /** `ok`: a real distance. `fault`: the sensor failed. `missing`: nothing arrived. */
  state: "ok" | "fault" | "missing";
  /** The distance to show, or null when there is no distance worth showing. */
  cm: number | null;
  /** The value in a few words: "83.2 cm", "no echo start", "No reading". */
  label: string;
  /** How to read a problem; absent when all is well. */
  help?: string;
  /** Which evidence decided it: the fault field, or the distance as a fallback. */
  basis: "fault" | "distance";
};

export function judgeSensor(
  cm: number | null | undefined,
  fault: string | null | undefined,
): SensorVerdict {
  const n = typeof cm === "number" && Number.isFinite(cm) ? cm : null;

  if (typeof fault === "string" && fault !== "") {
    if (fault === "ok") {
      return n === null
        ? {
            state: "missing",
            cm: null,
            label: "No distance sent",
            help: "The sensor said it was fine but no distance arrived.",
            basis: "fault",
          }
        : { state: "ok", cm: n, label: `${n.toFixed(1)} cm`, basis: "fault" };
    }

    return {
      state: "fault",
      cm: null,
      label: fault.replace(/_/g, " "),
      help: FAULT_HELP[fault] ?? `The firmware reported "${fault}".`,
      basis: "fault",
    };
  }

  if (n === null) {
    return {
      state: "missing",
      cm: null,
      label: "No reading",
      help: "Neither a distance nor a fault reason arrived.",
      basis: "distance",
    };
  }
  if (n >= NO_ECHO_CM) {
    return {
      state: "fault",
      cm: null,
      label: "No echo",
      help: "This firmware sends no fault reason, so this is judged from the distance: 400 cm is the timeout, not a measurement.",
      basis: "distance",
    };
  }

  return { state: "ok", cm: n, label: `${n.toFixed(1)} cm`, basis: "distance" };
}
