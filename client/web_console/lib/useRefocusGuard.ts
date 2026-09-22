"use client";
import { useRef } from "react";

/**
 * For a button whose own click can make ITSELF unmount (a "Try again" inside
 * an EmptyScene that the successful retry replaces, a "Clear the filter" /
 * "Show every status" that empties out once its own condition no longer
 * holds): React can't restore focus to an element that no longer exists, so
 * the browser drops it to `<body>` - a keyboard or screen-reader user loses
 * their place with no cue anything happened (design review, 2026-09-22,
 * found on Charging's retry buttons; the same shape exists on Sessions' and
 * Deposits' first-load-failure retry).
 *
 * `armIfFocused(el)` right before the action that might unmount `el`;
 * `landIfStranded()` after the update settles (state has committed, e.g. a
 * promise's `.then`/`.finally` or a `requestAnimationFrame` past a sync
 * `setState`). If focus really did end up on `<body>`, it moves to the page
 * heading (`#page-title`, see `PageHeader.tsx`) - always present, always a
 * sensible landing spot, unlike guessing at what replaced the button.
 */
export function useRefocusGuard() {
  const armed = useRef(false);

  const armIfFocused = (el: HTMLElement | null) => {
    armed.current = el !== null && document.activeElement === el;
  };

  const landIfStranded = () => {
    if (!armed.current) return;
    armed.current = false;
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.getElementById("page-title")?.focus();
      }
    });
  };

  return { armIfFocused, landIfStranded };
}
