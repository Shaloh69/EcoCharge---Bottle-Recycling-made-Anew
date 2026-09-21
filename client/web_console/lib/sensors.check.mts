// Checks for lib/sensors.ts (brief 16 section 11). The admin app has no test runner; this runs on
// Node's built-in TypeScript support and exits non-zero on a failure:
//
//   node --experimental-strip-types lib/sensors.check.mts
//
// The case that matters: a REAL echo is not capped at 400 cm, so 483.2 cm with fault=ok is a
// reading (seen live 2026-09-19), and 400.0 only means "no echo" when the fault field says so
// or is absent.
import { judgeSensor } from "./sensors.ts";

const cases: [string, ReturnType<typeof judgeSensor>, string, string][] = [
  ["483.2 cm with fault=ok is a REAL reading", judgeSensor(483.2, "ok"), "ok", "483.2 cm"],
  ["400.0 with no_echo_start is a fault", judgeSensor(400, "no_echo_start"), "fault", "no echo start"],
  ["fault=ok but no distance is missing", judgeSensor(undefined, "ok"), "missing", "No distance sent"],
  ["no fault field, 400.0 falls back to no echo", judgeSensor(400, undefined), "fault", "No echo"],
  ["no fault field, 83.2 falls back to ok", judgeSensor(83.2, undefined), "ok", "83.2 cm"],
  ["nothing at all is missing", judgeSensor(undefined, undefined), "missing", "No reading"],
  ["NaN distance is missing", judgeSensor(NaN, undefined), "missing", "No reading"],
  ["an unknown fault string is shown as a fault", judgeSensor(12, "weird_new_fault"), "fault", "weird new fault"],
  ["an empty-string fault falls back to the distance", judgeSensor(50, ""), "ok", "50.0 cm"],
];

let failures = 0;

for (const [name, v, state, label] of cases) {
  const ok = v.state === state && v.label === label;

  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}  ->  ${v.state} / ${v.label} / basis ${v.basis}`);
}
console.log(`failures: ${failures}`);
process.exit(failures ? 1 : 0);
