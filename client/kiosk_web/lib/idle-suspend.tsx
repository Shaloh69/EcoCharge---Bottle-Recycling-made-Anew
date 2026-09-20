"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/**
 * Lets any page tell KioskRoot "don't idle-timeout right now" — the real
 * gap docs/planning/02-design-mandate.md SS4.2 calls out: KioskRoot already
 * had a generic activity-based idle timer, but nothing FSM-aware suspended
 * it during SCANNING or bin-confirmation, where a user is *supposed* to
 * stand still without touching the screen. A longer timeout happening to
 * usually outlast a normal scan isn't the same as actually being suspended.
 */
interface IdleSuspendContextValue {
  suspended: boolean;
  setSuspended: (id: string, value: boolean) => void;
}

const IdleSuspendContext = createContext<IdleSuspendContextValue | null>(null);

export function IdleSuspendProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // A Set of active suspend-request IDs, not a single boolean — so two
  // independent callers (e.g. a future second "don't idle" reason) can't
  // clobber each other by both writing the same flag.
  const [reasons, setReasons] = useState<Set<string>>(new Set());

  const setSuspended = useCallback((id: string, value: boolean) => {
    setReasons((prev) => {
      // Unchanged membership returns the SAME Set, so React bails out. It used
      // to build a new Set every call, which (with the effect below keyed on
      // the whole context value) was an infinite update loop on every deposit
      // - "Maximum update depth exceeded" from mount on, since 2026-08-10.
      // Found 2026-09-20 by a harness that correlated the error with the page.
      if (value === prev.has(id)) return prev;
      const next = new Set(prev);

      if (value) next.add(id);
      else next.delete(id);

      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ suspended: reasons.size > 0, setSuspended }),
    [reasons, setSuspended],
  );

  return (
    <IdleSuspendContext.Provider value={value}>
      {children}
    </IdleSuspendContext.Provider>
  );
}

export function useIdleSuspendState() {
  const ctx = useContext(IdleSuspendContext);

  if (!ctx)
    throw new Error(
      "useIdleSuspendState must be used within IdleSuspendProvider",
    );

  return ctx.suspended;
}

/**
 * Call from any page/component: useSuspendIdle(true) while a "please don't
 * leave yet" state is active (SCANNING, bin-confirmation), useSuspendIdle
 * (false) — or just let the condition go false — once it passes. Registers
 * under a stable per-call id and always cleans up on unmount, so navigating
 * away mid-scan can't leave idle permanently suspended.
 */
export function useSuspendIdle(active: boolean, id = "default") {
  // Only the stable setter, never the context value: the value changes every
  // time `suspended` does, and keying on it re-ran this effect in a loop.
  const setSuspended = useContext(IdleSuspendContext)?.setSuspended;
  const idRef = useRef(id);

  useEffect(() => {
    if (!setSuspended) return;
    setSuspended(idRef.current, active);

    return () => setSuspended(idRef.current, false);
  }, [setSuspended, active]);
}
