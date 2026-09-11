"use client";
import { useMemo } from "react";

/**
 * Website hero animated background — ported from the kiosk 2026-09-11.
 *
 * `02-design-mandate.md` §4.5 superseded the Aurora direction on 2026-08-11 and
 * committed to falling leaves, explicitly for the Website hero as well as the
 * kiosk ("since §6 explicitly reasoned that the Website should reuse whatever
 * the Kiosk uses for consistency, the Website hero follows suit"). **The kiosk
 * got that change; this surface never did** — `app/page.tsx` was still
 * rendering `<AuroraBackground />` a month later, which is also what put a
 * decorative hero gradient on the page that §1 bans. Found by the design-review
 * pass and fixed here.
 *
 * A real leaf SVG shape (not emoji, not a photo) recolored to the product's own
 * eco-green/volt-amber/bloom-violet palette rather than literal autumn brown —
 * the leaf motif is the point, not the season. Pure CSS transform/opacity, no
 * canvas/WebGL; `prefers-reduced-motion` is handled globally in
 * `app/globals.css`.
 */

// Mostly green shades, with amber/violet as a deliberately rare accent
// (roughly 1-in-6 leaves) rather than an even split across all five hues.
const LEAF_COLORS = [
  "#16A34A", // eco-green-500
  "#15803D", // eco-green-600
  "#4ADE80", // eco-green-400
  "#16A34A",
  "#15803D",
  "#FBBF24", // volt-amber-400 accent
  "#4ADE80",
  "#15803D",
  "#16A34A",
  "#9B6FE0", // bloom-violet accent
  "#4ADE80",
  "#16A34A",
];

interface Leaf {
  id: number;
  left: string;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  rotateStart: number;
  color: string;
  opacity: number;
}

const LEAF_COUNT = 18;

export function FallingLeaves() {
  const leaves = useMemo<Leaf[]>(() => {
    return Array.from({ length: LEAF_COUNT }, (_, i) => ({
      id: i,
      left: `${(i * 5.7 + (i % 4) * 3.1) % 100}%`,
      size: 14 + (i % 5) * 4, // 14 -> 30px
      duration: 10 + (i % 6) * 2, // 10 -> 20s
      delay: -(i * 1.7),
      drift: 30 + (i % 4) * 18, // px of horizontal sway
      rotateStart: (i * 47) % 360,
      color: LEAF_COLORS[i % LEAF_COLORS.length],
      // Softer than the kiosk's 0.35-0.71. There the leaves sit on a deep
      // green hero band; here they sit on near-white *behind the headline*, so
      // the same alpha reads far stronger. §4.5: never behind body copy at
      // full strength.
      opacity: 0.16 + (i % 4) * 0.07,
    }));
  }, []);

  return (
    <div
      aria-hidden="true"
      // `absolute`, not `fixed`: fixed positioning pinned the leaves to the
      // viewport, so on the attract screen they drifted down across the white
      // action band and over the primary CTA — motion behind body copy and a
      // touch target, which SS1 rules out. Absolute confines them to whichever
      // relatively-positioned band renders them (the green hero here, the
      // full-screen idle overlay on IdleScreen).
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ zIndex: 0 }}
    >
      {leaves.map((leaf) => (
        <div
          key={leaf.id}
          style={{
            position: "absolute",
            left: leaf.left,
            top: -40,
            width: leaf.size,
            height: leaf.size,
            opacity: leaf.opacity,
            willChange: "transform",
            animation: `leaf-fall ${leaf.duration}s linear ${leaf.delay}s infinite`,
            // per-leaf sway distance/rotation fed in as custom properties so
            // one shared keyframe can drive every leaf differently
            ["--leaf-drift" as string]: `${leaf.drift}px`,
            ["--leaf-rotate-start" as string]: `${leaf.rotateStart}deg`,
          }}
        >
          <svg
            fill="none"
            height="100%"
            viewBox="0 0 24 24"
            width="100%"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M12 2C7 2 3 6.5 3 12c0 5.5 4 9.5 9 10 0-5.5 0-9.5 0-10-2.5-1-4.5-2.7-5.7-5C8 8.5 9.7 8 12 8c5 0 9 4 9 4 0-5.5-4-10-9-10Z"
              fill={leaf.color}
            />
          </svg>
        </div>
      ))}
    </div>
  );
}
