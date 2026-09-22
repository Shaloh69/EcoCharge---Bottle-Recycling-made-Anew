"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";

import s from "./pagination.module.css";

/**
 * "Page X of Y" plus prev/next (brief 16 §12 Q7's Tasks reference). No
 * rows-per-page control and no jump-to-page-number list: none of the four
 * endpoints this serves takes a page-size param, so a control offering one
 * would lie about what the server can do - recorded as "not taken" in
 * REFERENCES.md.
 */
export function Pagination({
  page,
  pages,
  onChange,
  disabled = false,
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}) {
  if (pages <= 1) return null;

  return (
    <nav aria-label="Pagination" className={s.bar}>
      <button
        aria-label="Previous page"
        className={s.btn}
        disabled={disabled || page <= 1}
        type="button"
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft aria-hidden size={16} strokeWidth={2} />
        <span>Previous</span>
      </button>
      <span className={`${s.status} ec-num`}>
        Page {page} of {pages}
      </span>
      <button
        aria-label="Next page"
        className={s.btn}
        disabled={disabled || page >= pages}
        type="button"
        onClick={() => onChange(page + 1)}
      >
        <span>Next</span>
        <ChevronRight aria-hidden size={16} strokeWidth={2} />
      </button>
    </nav>
  );
}
