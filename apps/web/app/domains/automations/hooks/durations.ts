export const UNITS = ["seconds", "minutes", "hours"] as const;
export type DurationUnit = (typeof UNITS)[number];

export const UNIT_MS: Record<DurationUnit, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000 };

/** In the largest unit that divides it exactly, else in seconds: 90 000 ms is 90 seconds, 5 400 000 is 90 minutes. */
export function splitDuration(ms: number): { amount: number; unit: DurationUnit } {
  const unit = [...UNITS].reverse().find((each) => ms > 0 && ms % UNIT_MS[each] === 0) ?? "seconds";
  return { amount: ms / UNIT_MS[unit], unit };
}

/** `1 minute`, `90 seconds`, `1.5 seconds`. */
export function describeDuration(ms: number): string {
  const { amount, unit } = splitDuration(ms);
  return `${amount} ${amount === 1 ? unit.slice(0, -1) : unit}`;
}
