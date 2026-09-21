"use client";

import type { ComponentPropsWithoutRef, MouseEvent } from "react";

import { Button, type ButtonProps } from "@mantine/core";

type Props = ButtonProps &
  Omit<ComponentPropsWithoutRef<"button">, keyof ButtonProps> & {
    /** Refuse clicks while true, but stay focusable. */
    locked?: boolean;
  };

/**
 * A button that refuses clicks WITHOUT the `disabled` attribute.
 *
 * Why: a native `disabled` button cannot hold focus, so pressing Enter on
 * "Forward" made it disabled for the length of the request and focus fell to
 * <body> - a keyboard user was thrown back to the top of the page after every
 * command (design review, 2026-09-22). `aria-disabled` keeps focus and still
 * tells a screen reader the button is off; Mantine styles `data-disabled` like
 * `:disabled`. The click is swallowed here, so a double press sends once.
 */
export function GuardedButton({ locked = false, onClick, ...rest }: Props) {
  return (
    <Button
      {...rest}
      aria-disabled={locked || undefined}
      data-disabled={locked || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (locked) {
          e.preventDefault();

          return;
        }
        onClick?.(e);
      }}
    />
  );
}
