import { expect, it } from "vitest";
import { describeStart, formatDuration } from "./describe";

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

it.each([
  ["Core.Schedule.Fired", { scheduledAt: "2026-12-12T14:00:00.000Z", manual: true }, "Started by hand"],
  ["Core.Schedule.Fired", { scheduledAt: "2026-12-12T14:00:00.000Z", manual: false }, "Started on schedule"],
  ["Core.Schedule.Fired", {}, "Started by Core.Schedule.Fired"],
  ["Maple.Test.Triggered", { note: "x" }, "Started by Maple.Test.Triggered"],
])("says what started a run: %s %j", (type, data, words) => {
  expect(describeStart({ type, data })).toBe(words);
});
