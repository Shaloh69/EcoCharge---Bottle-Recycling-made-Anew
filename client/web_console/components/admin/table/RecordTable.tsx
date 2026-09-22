"use client";
import type { SortDir } from "@/lib/useSort";

import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";

import s from "./record-table.module.css";

export interface RecordColumn<T> {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  /** IBM Plex Mono, tabular figures - every telemetry/ledger number (B2). */
  mono?: boolean;
  sortable?: boolean;
  /**
   * Dropped from the table at tablet width (<=820px) so the remaining
   * columns fit without a scrollbar (R3: no horizontal scroll at any gate
   * viewport). Still shown at phone width, where every column becomes its
   * own labelled line in a stacked card instead.
   */
  compact?: boolean;
  /**
   * Floor a squeezed column can't shrink past (px). Without one, a narrow
   * viewport can truncate short but meaning-bearing text with no visual
   * warning - a date column ellipsised to "Sep 22, 7:05 ..." silently drops
   * AM/PM, which reads as a wrong time rather than a cut-off one (found on
   * the Deposits page's 768px shot).
   */
  minWidth?: number;
  render: (row: T) => React.ReactNode;
}

interface RecordTableProps<T> {
  columns: RecordColumn<T>[];
  data: T[];
  getRowKey: (row: T) => string | number;
  sortKey: string | null;
  sortDir: SortDir;
  onSort: (key: string) => void;
  /** Shown in place of the body when `data` is empty - an EmptyScene, never a bare row. */
  empty?: React.ReactNode;
}

/**
 * The shared "list of records" table (brief 16 §12 Q7): sortable column
 * headers and dense rows, themed entirely from `--ec-*` tokens. Reused by
 * Sessions, Deposits, Charging and Credits rather than one-off built four
 * times, since they are the same shape (reference: satnaing/shadcn-admin's
 * Tasks page, MIT). No row-action menu: unlike Tasks, none of these four
 * records have a per-row admin action to offer (no edit/duplicate/delete on
 * a historical ledger row, no detail route to open) - recorded in
 * REFERENCES.md as "not taken" rather than invented.
 */
export function RecordTable<T>({
  columns,
  data,
  getRowKey,
  sortKey,
  sortDir,
  onSort,
  empty,
}: RecordTableProps<T>) {
  if (data.length === 0 && empty) {
    return <div className={s.card}>{empty}</div>;
  }

  return (
    <div className={s.card}>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              {columns.map((col) => {
                const active = sortKey === col.key;
                const ariaSort = !col.sortable
                  ? undefined
                  : active
                    ? sortDir === "asc"
                      ? "ascending"
                      : "descending"
                    : "none";

                return (
                  <th
                    key={col.key}
                    aria-sort={ariaSort}
                    className={col.compact ? `${s.th} ${s.compactCol}` : s.th}
                    scope="col"
                    style={{
                      textAlign: col.align ?? "left",
                      minWidth: col.minWidth,
                    }}
                  >
                    {col.sortable ? (
                      <button
                        aria-label={`Sort by ${col.label}, ${active ? (sortDir === "asc" ? "ascending" : "descending") : "not sorted"}`}
                        className={s.sortBtn}
                        data-active={active || undefined}
                        type="button"
                        onClick={() => onSort(col.key)}
                      >
                        {col.label}
                        {sortKey === col.key ? (
                          sortDir === "asc" ? (
                            <ChevronUp
                              aria-hidden
                              size={13}
                              strokeWidth={2.25}
                            />
                          ) : (
                            <ChevronDown
                              aria-hidden
                              size={13}
                              strokeWidth={2.25}
                            />
                          )
                        ) : (
                          <ChevronsUpDown
                            aria-hidden
                            size={13}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="ec-stagger">
            {data.map((row) => (
              <tr key={getRowKey(row)} className={s.row}>
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={[
                      s.td,
                      col.mono && "ec-num",
                      col.compact && s.compactCol,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    data-label={col.label}
                    style={{
                      textAlign: col.align ?? "left",
                      minWidth: col.minWidth,
                    }}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
