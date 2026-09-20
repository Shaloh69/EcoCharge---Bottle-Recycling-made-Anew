import { IconBattery, IconBoltFilled } from "@tabler/icons-react";

/**
 * "Charge" as the start image draws it: a closed horizontal battery with a
 * bolt inside. Tabler's own battery-charging breaks the outline around its
 * bolt and reads as "{⚡}" at kiosk sizes (found on /start, 2026-09-20).
 * The bolt is centred on the battery's BODY (x 4-19 of Tabler's 24-unit box),
 * not on the icon, which includes the terminal.
 */
export function ChargeGlyph({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  const bolt = size * 0.4;

  return (
    <span
      aria-hidden
      className={`relative inline-block ${className}`}
      style={{ width: size, height: size }}
    >
      <IconBattery className="absolute inset-0" size={size} stroke={1.6} />
      <IconBoltFilled
        className="absolute"
        size={bolt}
        style={{
          left: (11.5 / 24) * size - bolt / 2,
          top: size / 2 - bolt / 2,
        }}
      />
    </span>
  );
}
