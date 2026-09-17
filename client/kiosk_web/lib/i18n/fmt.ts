/**
 * Fill `{name}` placeholders. Unknown placeholders are left visible on purpose,
 * so a missing variable shows up on screen instead of silently vanishing.
 *
 * Kept out of ./index.tsx because that module is a client boundary, and this
 * is a pure function that lib/rejection.ts (and anything else) should be able
 * to import without dragging React context into it.
 */
export function fmt(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}
