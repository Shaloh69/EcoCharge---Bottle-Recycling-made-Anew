"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";

import s from "./pagination.module.css";

/**
 * "Page X of Y" plus prev/next (brief 16 §12 Q7's Tasks reference). No
 * rows-per-page control and no jump-to-page-number list: none of the four
 * endpoints this serves takes a page-size param, so a control offering one
 * would lie about what the server can do - recorded as "not taken" in
 * REFERENCES.md.
 *
 * Never a native `disabled` (design review, 2026-09-22, on Deposits): a
 * button that goes `disabled` the instant it's clicked drops keyboard focus
 * to `<body>` and never gets it back, even once the button re-enables - the
 * same bug class `GuardedButton` exists for elsewhere in this console.
 * `aria-disabled` keeps the button focusable and still tells a screen
 * reader it's off; the click is swallowed here instead.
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

  const prevOff = disabled || page <= 1;
  const nextOff = disabled || page >= pages;

  return (
    <nav aria-label="Pagination" className={s.bar}>
      <button
        aria-disabled={prevOff}
        aria-label="Previous page"
        className={s.btn}
        data-disabled={prevOff || undefined}
        type="button"
        onClick={() => !prevOff && onChange(page - 1)}
      >
        <ChevronLeft aria-hidden size={16} strokeWidth={2} />
        <span>Previous</span>
      </button>
      <span className={`${s.status} ec-num`}>
        Page {page} of {pages}
      </span>
      <button
        aria-disabled={nextOff}
        aria-label="Next page"
        className={s.btn}
        data-disabled={nextOff || undefined}
        type="button"
        onClick={() => !nextOff && onChange(page + 1)}
      >
        <span>Next</span>
        <ChevronRight aria-hidden size={16} strokeWidth={2} />
      </button>
    </nav>
  );
}
