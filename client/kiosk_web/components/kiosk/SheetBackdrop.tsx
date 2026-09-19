import {
  SHEET_POLY,
  START_CREST,
  STAGE_H,
  STAGE_W,
  sheetPath,
} from "@/lib/sheet";

/**
 * The start page's ground, blob, hills and curved sheet, for every other kiosk
 * page (brief B3: the image's shape language on every screen, once and big).
 *
 * `crest` is where this page's sheet tops out at x = 540; the start page's is
 * ~1162. The traced decoration (brand/kiosk/start-background.svg) has two
 * parts that must move differently: the top-left blob stays at the top of the
 * screen, while the hills and leaf sprigs belong where the sheet meets the
 * ground, so they move with the sheet. Anything passed as `between` (a mascot)
 * sits in front of the decoration and BEHIND the sheet, so the sheet hides a
 * waist-cut figure exactly as on the start page (brief §3.2).
 *
 * Every layer here is pointer-events-none: a full-stage layer above a control
 * swallows its taps (found twice on /start).
 */
export function SheetBackdrop({
  crest,
  between,
}: {
  crest: number;
  between?: React.ReactNode;
}) {
  const shift = crest - START_CREST;

  return (
    <>
      <div className="pointer-events-none absolute inset-0 bg-ec-ground" />
      {/* the blob: only the top 320 px of the trace, in place */}
      <img
        alt=""
        className="pointer-events-none absolute left-0 top-0"
        height={1400}
        src="/brand/start-background.svg"
        style={{ clipPath: "inset(0 0 1080px 0)" }}
        width={STAGE_W}
      />
      {/* the hills, sprigs and right edge: the trace below y 700, moved with the sheet */}
      <img
        alt=""
        className="pointer-events-none absolute left-0"
        height={1400}
        src="/brand/start-background.svg"
        style={{ top: shift, clipPath: "inset(700px 0 0 0)" }}
        width={STAGE_W}
      />
      {between}
      <svg
        aria-hidden
        className="pointer-events-none absolute left-0 top-0"
        height={STAGE_H}
        viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
        width={STAGE_W}
      >
        {/* same construction as /start: band 6 px above the curve, sheet 17 below */}
        <path
          className="fill-ec-sheet-band"
          d={sheetPath(SHEET_POLY, shift - 6)}
        />
        <path className="fill-ec-sheet" d={sheetPath(SHEET_POLY, shift + 17)} />
      </svg>
    </>
  );
}
