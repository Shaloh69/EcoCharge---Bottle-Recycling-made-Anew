"use client";

import s from "./mascot-head.module.css";
import { useMascotRoll } from "./MascotContext";

/**
 * A small head-and-shoulders mark of the mascot in a circle (brief 16 §3.3: "a
 * small head-and-shoulders mark in the sidebar or header"). Both stills are cut
 * at the waist in the source, but a circle crop of the top of the picture never
 * shows that edge, so this is the one place the mascot can stand alone.
 *
 * Same roll as everywhere: Buer, or one time in a hundred the suit mascot
 * (`?mascot=male` forces it). Nothing renders until the roll is in.
 */
export function MascotHead({ size = 40 }: { size?: number }) {
  const mascot = useMascotRoll();

  return (
    <span
      aria-hidden
      className={s.head}
      data-mascot={mascot ?? "pending"}
      style={{ width: size, height: size }}
    >
      {mascot && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          src={
            mascot === "easterEgg"
              ? "/brand/mascot-easter-egg.webp"
              : "/brand/mascot-default.webp"
          }
        />
      )}
    </span>
  );
}
