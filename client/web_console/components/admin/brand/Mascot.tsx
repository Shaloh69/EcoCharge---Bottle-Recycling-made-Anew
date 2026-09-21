"use client";

import Image from "next/image";

import { useMascotRoll } from "./MascotContext";

/**
 * The mascot for this appearance: Buer, or - one time in a hundred - the suit
 * mascot (brief 16 §3.4). The roll is `useMascotRoll()`: cryptographic, once per
 * mount, `?mascot=male` / `?mascot=default` to force it for a screenshot.
 *
 * Both stills are CUT AT THE WAIST in the source (brief §3.2), so a parent must
 * hide the bottom edge behind a container or a sheet; this component never
 * floats one. Nothing renders until the roll is in (rolling during server
 * render would give the server and the browser different answers).
 */
const SIZES = {
  buer: { src: "/brand/mascot-default.webp", width: 1046, height: 889 },
  easterEgg: { src: "/brand/mascot-easter-egg.webp", width: 884, height: 1028 },
} as const;

export function Mascot({ className }: { className?: string }) {
  const mascot = useMascotRoll();

  if (!mascot) return null;

  const m = SIZES[mascot];

  return (
    <Image
      aria-hidden
      priority
      unoptimized
      alt=""
      className={className}
      data-mascot={mascot}
      height={m.height}
      src={m.src}
      width={m.width}
    />
  );
}
