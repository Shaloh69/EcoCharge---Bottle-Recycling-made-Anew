"use client";

/**
 * Persistent bottom confirm bar for the charging flow, per
 * docs/planning/02-design-mandate.md SS4.6:
 * (Back | You Selected: Station N | Confirm).
 *
 * The `StationGrid` that used to live here was removed 2026-09-11 when the
 * charging picker moved onto the shared `SlotRail` (§4.7.2) — one slot visual
 * for both the main page and the picker. The old grid could not show how long
 * an occupied port had been running, so a user choosing a slot had no way to
 * see which one was about to free up. Deleted rather than left dangling,
 * matching this surface's existing practice for superseded components.
 */
export function StationConfirmBar({
  selected,
  disabled,
  loading,
  onBack,
  onConfirm,
}: {
  selected: number | null;
  disabled: boolean;
  loading: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="sticky bottom-0 left-0 right-0 flex items-center gap-3 px-5 py-4"
      style={{
        background: "#FFFFFF",
        borderTop: "1px solid #E5EFE8",
        boxShadow: "0 -4px 20px rgba(20,35,27,0.06)",
      }}
    >
      <button
        className="text-sm font-semibold text-[#4A6B58] px-4 py-3 rounded-xl active:scale-95 transition-all"
        type="button"
        onClick={onBack}
      >
        ← Back
      </button>
      <div className="flex-1 text-center text-sm font-semibold text-[#14231B]">
        {selected ? `You Selected: Station ${selected}` : "Select a station"}
      </div>
      <button
        className="text-white text-sm font-bold px-6 py-3 rounded-xl active:scale-95 transition-all disabled:opacity-40"
        disabled={disabled}
        style={{ background: "#16A34A" }}
        type="button"
        onClick={onConfirm}
      >
        {loading ? "Starting…" : "Confirm"}
      </button>
    </div>
  );
}
