import { expect, it } from "vitest";
import { describeDuration, splitDuration } from "./durations.js";

it.each([
  [1000, 1, "seconds", "1 second"],
  [60_000, 1, "minutes", "1 minute"],
  [90_000, 90, "seconds", "90 seconds"],
  [5_400_000, 90, "minutes", "90 minutes"],
  [7_200_000, 2, "hours", "2 hours"],
  [1500, 1.5, "seconds", "1.5 seconds"],
])("splits %i ms into %d %s, or %s", (ms, amount, unit, words) => {
  expect(splitDuration(ms)).toEqual({ amount, unit });
  expect(describeDuration(ms)).toBe(words);
});
