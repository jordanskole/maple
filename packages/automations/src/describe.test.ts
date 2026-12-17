import { expect, it } from "vitest";
import { describeParams, describeStart, formatDuration, labelOf } from "./describe.js";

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
  ["Core.Schedule.Fired", {}, "Started: On a schedule"],
  ["Maple.Test.Triggered", { note: "x" }, "Started: Maple.Test.Triggered"],
])("says what started a run: %s %j", (type, data, words) => {
  expect(describeStart({ type, data })).toBe(words);
});

it.each([
  ["event", "Core.Schedule.Fired", "On a schedule"],
  ["action", "getForecast", "Get the forecast"],
  ["action", "wait", "Wait"],
  ["action", "logNote", "logNote"],
  ["event", "getForecast", "getForecast"],
] as const)("calls the %s %s %s", (kind, type, label) => {
  expect(labelOf(kind, type)).toBe(label);
});

it.each([
  [{ type: "wait", durationMs: 60_000 }, "1 minute"],
  [{ type: "getForecast", place: "Chicago, IL", units: "fahrenheit" }, "Chicago, IL, fahrenheit"],
  [{ type: "logNote", text: "hi" }, "hi"],
])("writes an action's settings in a line: %j", (action, line) => {
  expect(describeParams(action)).toBe(line);
});
