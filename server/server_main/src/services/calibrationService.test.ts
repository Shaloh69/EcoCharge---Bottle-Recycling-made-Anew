import { describe, expect, it } from "vitest";

import { SETTING_DEFAULTS } from "./settingsService";
import {
  applyCalibration,
  calibrationFor,
  phaseFromResistiveLoad,
  rotatePower,
} from "./calibrationService";

const S = { ...SETTING_DEFAULTS };

describe("per-port calibration", () => {
  it("uses each port's own factor, because every ZMPT pot is set differently", () => {
    expect(calibrationFor(S, 1).voltage).toBeCloseTo(4.04);
    expect(calibrationFor(S, 2).voltage).toBeCloseTo(5.11);
    expect(calibrationFor(S, 3).voltage).toBeCloseTo(6.36);
    expect(calibrationFor(S, 4).voltage).toBeCloseTo(5.21);
  });

  it("turns the measured readings into the metered 238 V", () => {
    const ports = [
      { port: 1, voltage: 58.9 },
      { port: 2, voltage: 46.6 },
      { port: 3, voltage: 37.4 },
    ];
    const out = applyCalibration(ports, S);

    for (const p of out) expect(p.voltage).toBeGreaterThan(235);
    for (const p of out) expect(p.voltage).toBeLessThan(241);
  });

  it("scales real power by BOTH factors, since watts is volts times amps", () => {
    // Phase pinned to 0: this test is about the scale factors alone.
    const s = {
      ...S,
      calib_voltage_mult_p1: "4",
      calib_current_mult_p1: "2",
      calib_phase_deg_p1: "0",
    };
    const [p] = applyCalibration([{ port: 1, voltage: 50, current: 0.5, watts: 10 }], s);

    expect(p.voltage).toBe(200);
    expect(p.current).toBe(1);
    expect(p.watts).toBe(80); // 10 x 4 x 2, not 10 x 4
  });

  it("leaves a port alone when its factors are 1", () => {
    const s = { ...S, calib_voltage_mult_p4: "1", calib_phase_deg_p4: "0" };
    const [p] = applyCalibration([{ port: 4, voltage: 1.6, current: 0.09, watts: 0.1 }], s);

    expect(p).toEqual({ port: 4, voltage: 1.6, current: 0.09, watts: 0.1 });
  });

  it("passes through fields the firmware did not send", () => {
    const [p] = applyCalibration([{ port: 1, relay_on: true, overcurrent: false }], S);

    expect(p).toEqual({ port: 1, relay_on: true, overcurrent: false });
    expect(p.voltage).toBeUndefined();
  });

  it("falls back to 1 for an unset or malformed factor rather than zeroing a reading", () => {
    const s = { ...S, calib_voltage_mult_p1: "not-a-number" };

    expect(applyCalibration([{ port: 1, voltage: 50 }], s)[0].voltage).toBe(50);
  });

  it("does not mutate the caller's parsed request body", () => {
    const ports = [{ port: 1, voltage: 58.9 }];
    applyCalibration(ports, S);
    expect(ports[0].voltage).toBe(58.9);
  });
});

describe("sensor phase correction", () => {
  // What the hardware actually produced on 2026-09-13: a soldering iron (a
  // resistive load, so true power factor 1.0) read -0.53 x volts x amps on
  // every wired port. Model that as a pair on a circle of magnitude 51 W.
  const MAG = 51;
  const measuredAngle = Math.acos(-0.53); // ~122 degrees
  const p = MAG * Math.cos(measuredAngle);
  const q = MAG * Math.sin(measuredAngle);

  it("derives the angle that makes a resistive load read full positive power", () => {
    const theta = phaseFromResistiveLoad(p, q);

    expect(rotatePower(p, q, theta)).toBeCloseTo(MAG, 6);
  });

  it("turns the measured -27 W back into the true +51 W", () => {
    const theta = phaseFromResistiveLoad(p, q);

    expect(p).toBeCloseTo(-27.0, 0); // the number on the screen
    expect(rotatePower(p, q, theta)).toBeCloseTo(51, 0);
  });

  it("preserves a real device's own power factor rather than forcing PF=1", () => {
    // Same sensor error, but a charger that genuinely draws 60 degrees out of
    // phase: it must still read PF 0.5, not 1.0.
    const theta = phaseFromResistiveLoad(p, q);
    const deviceAngle = measuredAngle + Math.PI / 3;
    const corrected = rotatePower(
      MAG * Math.cos(deviceAngle),
      MAG * Math.sin(deviceAngle),
      theta,
    );

    expect(corrected / MAG).toBeCloseTo(Math.cos(Math.PI / 3), 6); // 0.5
  });

  it("changes nothing when the correction is zero", () => {
    expect(rotatePower(12, 5, 0)).toBe(12);
  });

  it("turns the real measured pair into positive power at the fitted angle", () => {
    // Port 4, 2026-09-13 12:35:14: p = -25.5, q = -10.4, V*A = 40.7.
    const corrected = rotatePower(-25.5, -10.4, 154.4);

    expect(corrected).toBeCloseTo(27.5, 0);
    expect(corrected).toBeLessThan(40.7); // never exceeds apparent power
  });

  it("applies the rotation through applyCalibration, before the scale factors", () => {
    const s = {
      ...SETTING_DEFAULTS,
      calib_voltage_mult_p1: "2",
      calib_current_mult_p1: "1",
      calib_phase_deg_p1: "90",
    };
    // At +90 degrees the rotation returns -q, so 0 in-phase and -10 quadrature
    // becomes +10, then doubled by the voltage factor.
    const [out] = applyCalibration([{ port: 1, watts: 0, watts_q: -10 }], s);

    expect(out.watts).toBe(20);
  });

  it("treats a frame with no quadrature field as pure in-phase", () => {
    const s = { ...SETTING_DEFAULTS, calib_phase_deg_p1: "0" };
    const [out] = applyCalibration([{ port: 1, watts: 9 }], s);

    expect(out.watts).toBeCloseTo(9 * 4.04, 2);
  });
});

describe("an open relay delivers no power", () => {
  it("zeroes both components, so pickup cannot become phantom watts", () => {
    // Real idle readings from 2026-09-13: near-zero in-phase, large quadrature.
    const [out] = applyCalibration(
      [{ port: 1, current: 0.11, watts: 0.4, watts_q: -221, relay_on: false }],
      { ...SETTING_DEFAULTS, calib_phase_deg_p1: "122" },
    );

    expect(out.watts).toBe(0);
    expect(out.watts_q).toBe(0);
    expect(out.welded_relay_suspected).toBeUndefined();
  });

  it("flags a possible welded relay when current flows with the relay open", () => {
    const [out] = applyCalibration(
      [{ port: 2, current: 0.9, watts: 5, relay_on: false }],
      SETTING_DEFAULTS,
    );

    expect(out.welded_relay_suspected).toBe(true);
    expect(out.watts).toBe(0);
  });

  it("leaves an energised port's power alone", () => {
    const [out] = applyCalibration(
      [{ port: 1, current: 0.21, watts: 10, watts_q: 0, relay_on: true }],
      { ...SETTING_DEFAULTS, calib_phase_deg_p1: "0" },
    );

    expect(out.watts).toBeCloseTo(10 * 4.04, 2);
  });
});
