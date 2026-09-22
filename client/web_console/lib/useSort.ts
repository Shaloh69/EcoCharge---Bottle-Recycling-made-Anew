"use client";
import { useMemo, useState } from "react";

export type SortDir = "asc" | "desc";

export interface SortableColumn<T> {
  key: string;
  /** Absent = the column is not sortable. */
  sortValue?: (row: T) => number | string;
}

/**
 * Client-side sort of an already-loaded batch of rows - the whole set for an
 * unpaginated endpoint, or just the current page for a server-paginated one.
 * The latter is still honest: nothing here claims to reorder a row the
 * browser has never received, only the ones already on screen.
 */
export function useSort<T>(
  rows: T[],
  columns: SortableColumn<T>[],
  initial?: { key: string; dir: SortDir },
) {
  const [sortKey, setSortKey] = useState<string | null>(initial?.key ?? null);
  const [sortDir, setSortDir] = useState<SortDir>(initial?.dir ?? "desc");

  const toggleSort = (key: string) => {
    if (!columns.some((c) => c.key === key && c.sortValue)) return;
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);

    if (!col?.sortValue) return rows;
    const value = col.sortValue;
    const copy = [...rows];

    copy.sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;

      return sortDir === "asc" ? cmp : -cmp;
    });

    return copy;
  }, [rows, sortKey, sortDir, columns]);

  return { sorted, sortKey, sortDir, toggleSort };
}
