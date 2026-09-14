import { describe, expect, it } from "vitest";

import { binLevelFrom, isNoEcho } from "./binLevelService";
import { SETTING_DEFAULTS } from "./settingsService";

const S = { ...SETTING_DEFAULTS };

describe("a sensor that is not echoing is not an empty bin", () => {
  it("returns null for the real 2026-09-14 reading, not 0%", () => {
    // Exactly what the hardware reported with the ultrasonics wired: all three
    // channels at ULTRASONIC_MAX_DISTANCE_CM, the no-echo timeout constant.
    const b = binLevelFrom(
      { entrance_cm: 400, bin_top_cm: 400, bin_bot_cm: 400 },
      S,
    );

    expect(b.percent).toBeNull();
    expect(b.status).toBe("no_echo");
    expect(b.full).toBe(false);
    expect(b.almostFull).toBe(false);
  });

  it("treats a hair under the max as no echo too, since it round-trips as a float", () => {
    expect(isNoEcho(399.9, 400)).toBe(true);
    expect(isNoEcho(399.0, 400)).toBe(false);
  });

  it("says nothing when the frame carries no ultrasonic block at all", () => {
    expect(binLevelFrom(null, S).status).toBe("no_reading");
    expect(binLevelFrom({}, S).percent).toBeNull();
  });

  it("refuses a distance far outside the bin rather than clamping to a confident 0", () => {
    const b = binLevelFrom({ bin_top_cm: 250 }, S);

    expect(b.percent).toBeNull();
    expect(b.status).toBe("out_of_range");
  });
});

describe("mapping a real distance to a percentage", () => {
  it("reads empty at the empty distance and full at the full distance", () => {
    expect(binLevelFrom({ bin_top_cm: 60 }, S).percent).toBe(0);
    expect(binLevelFrom({ bin_top_cm: 12 }, S).percent).toBe(100);
  });

  it("puts the midpoint at half", () => {
    expect(binLevelFrom({ bin_top_cm: 36 }, S).percent).toBe(50);
  });

  it("gets closer to full as the pile rises toward the sensor", () => {
    const high = binLevelFrom({ bin_top_cm: 20 }, S).percent!;
    const low = binLevelFrom({ bin_top_cm: 50 }, S).percent!;

    expect(high).toBeGreaterThan(low);
  });

  it("raises almostFull at the threshold and full only at the cutoff", () => {
    // 80% of the 60->12 span is 21.6 cm; 95% is 14.4 cm.
    const almost = binLevelFrom({ bin_top_cm: 21 }, S);
    const brim = binLevelFrom({ bin_top_cm: 14 }, S);

    expect(almost.almostFull).toBe(true);
    expect(almost.full).toBe(false);
    expect(brim.full).toBe(true);
  });

  it("is driven by settings, so calibrating the bin never means a reflash", () => {
    const deep = { ...S, bin_empty_cm: "120", bin_full_cm: "20" };

    expect(binLevelFrom({ bin_top_cm: 70 }, deep).percent).toBe(50);
    // The same 70 cm against the default 60 cm bin is just past empty, which
    // is ordinary measurement spread rather than a broken sensor, so it reads
    // as an empty bin. Only a wildly wrong distance is refused outright.
    expect(binLevelFrom({ bin_top_cm: 70 }, S).percent).toBe(0);
    expect(binLevelFrom({ bin_top_cm: 70 }, S).status).toBe("ok");
  });

  it("draws the line between measurement spread and a nonsense distance", () => {
    // Slack runs to 1.5x empty: 90 cm still reads empty, 91 cm is refused.
    expect(binLevelFrom({ bin_top_cm: 90 }, S).status).toBe("ok");
    expect(binLevelFrom({ bin_top_cm: 91 }, S).status).toBe("out_of_range");
  });

  it("never returns a percentage outside 0-100", () => {
    for (const cm of [13, 20, 30, 45, 59]) {
      const p = binLevelFrom({ bin_top_cm: cm }, S).percent!;

      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(100);
    }
  });
});
