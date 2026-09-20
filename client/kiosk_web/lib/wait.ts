/**
 * How long until a busy slot frees up, in words - the hub and the charging
 * page both say it, so they say it the same way.
 *
 * Deliberately vague ("in about 12 minutes"): the figure comes from a port's
 * remaining timer, and a person reading an exact countdown would stand there
 * watching it. Null means no busy slot has a timer to read.
 */
export function waitText(seconds: number | null): string {
  if (seconds === null) return "before long";
  const m = Math.ceil(seconds / 60);

  if (m <= 1) return "in about a minute";
  if (m < 60) return `in about ${m} minutes`;
  const h = Math.floor(m / 60);

  return `in about ${h} hour${h > 1 ? "s" : ""}`;
}
