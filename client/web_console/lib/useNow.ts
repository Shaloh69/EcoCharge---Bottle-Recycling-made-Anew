"use client";

import { useEffect, useState } from "react";

/** The current time, re-read every `everyMs`, so "checked 2 min ago" keeps counting. */
export function useNow(everyMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);

    return () => clearInterval(id);
  }, [everyMs]);

  return now;
}
