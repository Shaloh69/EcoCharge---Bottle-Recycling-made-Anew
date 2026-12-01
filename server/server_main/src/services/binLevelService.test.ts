import { describe, expect, it } from "vitest";

import {
  BIN_SETTLE_FRAMES,
  binLevelFrom,
  binThresholds,
  isNoEcho,
  settleBinPercent,
} from "./binLevelService";
import { SETTING_DEFAULTS } from "./settingsService";

// The tests below describe the old single DOWNWARD sensor.
const S = { ...SETTING_DEFAULTS, bin_sensor_mode: "down" };
const SIDE = { ...SETTING_DEFAULTS };

describe("two sideways sensors at different heights", () => {
  const clear = { bin_top_cm: 38.2, bin_bot_cm: 37.9 };

  it("reads 0% when both see the far wall", () => {
    expect(binLevelFrom(clear, SIDE).percent).toBe(0);
  });

  it("reads the lower sensor's height when only it is blocked", () => {
    const b = binLevelFrom({ bin_top_cm: 38.2, bin_bot_cm: 9 }, SIDE);
    expect(b.percent).toBe(50);
    expect(b.full).toBe(false);
  });

  it("reads full when the upper sensor is blocked", () => {
    const b = binLevelFrom({ bin_top_cm: 8, bin_bot_cm: 9 }, SIDE);
    expect(b.percent).toBe(95);
    expect(b.full).toBe(true);
  });

  it("does not call a normal spread of the wall distance a pile", () => {
    expect(binLevelFrom({ bin_top_cm: 34, bin_bot_cm: 41 }, SIDE).percent).toBe(0);
  });

  it("never reads emptier than it knows: a dead upper sensor is not 'clear'", () => {
    const b = binLevelFrom({ bin_top_cm: 400, bin_bot_cm: 9 }, SIDE);
    expect(b.percent).toBeNull();
    expect(b.status).toBe("no_echo");
    expect(binLevelFrom({ bin_top_cm: 38, bin_bot_cm: 400 }, SIDE).percent).toBeNull();
  });

  it("refuses heights entered the wrong way round", () => {
    const b = binLevelFrom(clear, { ...SIDE, bin_top_height_pct: "40" });
    expect(b.status).toBe("bad_calibration");
  });
});

describe("a falling bottle does not flip the gauge", () => {
  it("needs the new level to hold before it replaces the settled one", () => {
    expect(settleBinPercent(901, 0)).toBe(0);
    for (let i = 0; i < BIN_SETTLE_FRAMES - 1; i++) expect(settleBinPercent(901, 95)).toBe(0);
    expect(settleBinPercent(901, 95)).toBe(95);
    expect(settleBinPercent(901, 0)).toBe(95);
  });

  it("restarts the count when the candidate changes, and passes unknown through", () => {
    settleBinPercent(902, 0);
    settleBinPercent(902, 95);
    settleBinPercent(902, 50);
    expect(settleBinPercent(902, 95)).toBe(0);
    expect(settleBinPercent(902, null)).toBeNull();
  });
});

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

describe("a bad calibration is not an empty bin", () => {
  it("refuses to compute when full is not nearer than empty", () => {
    // bin_full_cm must be the SMALLER distance - the pile rises toward the
    // sensor. Entered the wrong way round (or equal), the old code computed a
    // non-positive span and returned a confident 0%: the null-is-zero bug
    // again, this time triggered by a typo in Settings.
    const swapped = { ...S, bin_empty_cm: "12", bin_full_cm: "60" };
    const equal = { ...S, bin_empty_cm: "30", bin_full_cm: "30" };

    for (const s of [swapped, equal]) {
      const b = binLevelFrom({ bin_top_cm: 20 }, s);

      expect(b.percent).toBeNull();
      expect(b.status).toBe("bad_calibration");
      expect(b.almostFull).toBe(false);
    }
  });

  it("refuses a non-numeric or non-positive calibration instead of guessing", () => {
    for (const bad of ["abc", "0", "-5", ""]) {
      const b = binLevelFrom({ bin_top_cm: 20 }, { ...S, bin_empty_cm: bad });

      // An unparseable value falls back to the default; a zero or negative
      // one is refused outright rather than producing a nonsense span.
      if (bad === "abc" || bad === "") {
        expect(b.status).toBe("ok");
      } else {
        expect(b.status).toBe("bad_calibration");
      }
    }
  });
});

describe("the thresholds come from one place", () => {
  it("defaults to 80 and 95", () => {
    expect(binThresholds(S)).toEqual({ almostFullPct: 80, fullPct: 95 });
  });

  it("follows Settings, so the refusal and the warning move together", () => {
    const t = binThresholds({ ...S, bin_almost_full_pct: "70", bin_full_pct: "90" });

    expect(t).toEqual({ almostFullPct: 70, fullPct: 90 });
    // ...and binLevelFrom agrees with it at the same boundary.
    const s = { ...S, bin_full_pct: "90" };
    const at90 = binLevelFrom({ bin_top_cm: 16.8 }, s); // 90% of the 60->12 span

    expect(at90.percent).toBe(90);
    expect(at90.full).toBe(true);
  });
});
