import { describe, expect, it } from "vitest";

import { SETTING_DEFAULTS } from "./settingsService";
import { creditTiers, roundToHalf, tierForVolume } from "./creditService";

const tiers = creditTiers({ ...SETTING_DEFAULTS });
const points = (ml: number) => roundToHalf(tierForVolume(ml, tiers).points);

describe("thesis Table 2.3 (revised 2026-10-30): bottle size -> points (1 point = 1 minute)", () => {
  it("pays every size the table lists exactly", () => {
    expect(points(190)).toBe(0.5);
    expect(points(237)).toBe(1);
    expect(points(290)).toBe(1);
    expect(points(350)).toBe(3);
    expect(points(500)).toBe(3);
    expect(points(1000)).toBe(5);
    expect(points(1500)).toBe(8);
    expect(points(1750)).toBe(8);
    expect(points(2000)).toBe(10);
  });

  it("rounds sizes between rows DOWN to the row they reach", () => {
    // Sizes the AI model knows that the table does not list.
    expect(points(296)).toBe(1);
    expect(points(330)).toBe(1);
    expect(points(349)).toBe(1);
    expect(points(390)).toBe(3);
    expect(points(900)).toBe(3);
  });

  it("gives a bottle below the first row the first row, never zero", () => {
    expect(points(150)).toBe(0.5);
  });

  it("covers every volume class in the deployed classifier", () => {
    // label_maps.volume of server_AI/models/best_classifier.pt, read 2026-10-01.
    for (const ml of [190, 237, 290, 296, 330, 350, 390, 500, 900, 1000, 1500]) {
      expect(points(ml)).toBeGreaterThan(0);
    }
  });

  it("keeps points on half steps", () => {
    expect(roundToHalf(0.5)).toBe(0.5);
    expect(roundToHalf(2.74)).toBe(2.5);
    expect(roundToHalf(2.76)).toBe(3);
  });
});
