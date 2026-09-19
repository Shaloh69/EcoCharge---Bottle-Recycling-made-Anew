import placement from "@/lib/brand/mascot-placement.json";

/**
 * The bottom sheet's top edge - the start-page image's own curve, measured per
 * column and fitted (brand/mascot/placement.json, brief §2.2). Every kiosk page
 * draws its sheet on this one curve so the surface reads as one design.
 */
export const STAGE_W = 1080;
export const STAGE_H = 1920;

export const SHEET_POLY: number[] = placement.default.sheetEdgePoly;
export const SHEET_POLY_EASTER_EGG: number[] =
  placement.easterEgg.sheetEdgePoly;

/** Where the start page's curve crests (y at x = 540). Other pages shift from it. */
export const START_CREST = SHEET_POLY.reduce((acc, c) => acc * 540 + c, 0);

export function sheetY(poly: number[], x: number, offset = 0) {
  return poly.reduce((acc, c) => acc * x + c, 0) + offset;
}

/** A closed path from the curve (plus `offset` px) down to the frame's bottom. */
export function sheetPath(poly: number[], offset = 0) {
  let d = `M0 ${sheetY(poly, 0, offset).toFixed(1)}`;

  for (let x = 12; x <= STAGE_W; x += 12)
    d += ` L${x} ${sheetY(poly, x, offset).toFixed(1)}`;

  return `${d} L${STAGE_W} ${STAGE_H} L0 ${STAGE_H} Z`;
}
