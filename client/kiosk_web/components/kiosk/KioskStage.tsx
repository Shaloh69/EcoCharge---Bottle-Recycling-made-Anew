"use client";

import { useEffect, useRef, useState } from "react";

/** The kiosk panel: 1080x1920 portrait (brief §2, R3 - the kiosk's only viewport). */
export const STAGE_W = 1080;
export const STAGE_H = 1920;

/**
 * A fixed 1080x1920 frame whose children are placed in the panel's own
 * pixel coordinates - the same coordinates the brand assets were measured
 * in (`brand/*.json`), so a page built on it overlays its reference image.
 *
 * On the kiosk the viewport IS 1080x1920 and the scale is exactly 1. Anywhere
 * smaller (a laptop during development) the whole frame scales down to fit,
 * rather than reflowing into a layout the kiosk never shows.
 */
export function KioskStage({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = box.current;

    if (!el) return;
    const fit = () =>
      setScale(
        Math.min(1, el.clientWidth / STAGE_W, el.clientHeight / STAGE_H),
      );
    const ro = new ResizeObserver(fit);

    ro.observe(el);
    fit();

    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={box}
      className={`relative flex-1 overflow-hidden ${className}`}
      style={{ minHeight: 0 }}
    >
      <div
        className="absolute left-1/2 top-0 origin-top overflow-hidden"
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transform: `translateX(-50%) scale(${scale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}
