import { expect, it } from "vitest";
import { formatDuration } from "./describe";

const START = "2026-12-12T14:00:00.000Z";

it.each([
  [0, "0.0s"],
  [400, "0.4s"],
  [59_940, "59.9s"],
  [59_960, "1m"],
  [5 * 60_000, "5m"],
  [59.6 * 60_000, "1h"],
  [130 * 60_000, "2h 10m"],
])("writes %i ms as %s", (ms, text) => {
  expect(formatDuration(START, new Date(Date.parse(START) + ms).toISOString())).toBe(text);
});
