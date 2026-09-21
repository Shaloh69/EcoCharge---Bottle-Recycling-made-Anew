"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { forcedMascot, type Mascot, rollMascot, useMascot } from "@/lib/mascot";

/**
 * ONE mascot roll per page view, shared by everything on the screen.
 *
 * `useMascot()` rolls once per component mount, which is right for a single
 * mascot on a page (the login) and wrong for a shell: the header mark, the
 * hero and every empty state each rolled on their own, so one screen could show
 * Buer and the suit mascot together. The design review found it. Here the shell
 * rolls once per page view (a route change is a new view), and a `?mascot=`
 * force given on the way in holds for the whole visit so it can be screenshot.
 */
const MascotContext = createContext<Mascot | null | undefined>(undefined);

export function MascotProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mascot, setMascot] = useState<Mascot | null>(null);
  const forced = useRef<Mascot | null | undefined>(undefined);

  useEffect(() => {
    if (forced.current === undefined) {
      forced.current = forcedMascot(window.location.search);
    }
    setMascot(forced.current ?? rollMascot());
  }, [pathname]);

  return (
    <MascotContext.Provider value={mascot}>{children}</MascotContext.Provider>
  );
}

/** The shared roll inside the shell; its own roll anywhere else (the login). */
export function useMascotRoll(): Mascot | null {
  const shared = useContext(MascotContext);
  const own = useMascot();

  return shared === undefined ? own : shared;
}
