import { expect, it } from "vitest";
import { describeOutcome, describeParams, describeStart, formatDuration, labelOf } from "./describe.js";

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
  [{ type: "waitUntil", time: "17:00", days: ["tue", "thu"], timeZone: "America/Chicago" }, "Tue, Thu at 5:00 PM, America/Chicago"],
  [{ type: "waitUntil", time: "", days: ["tue"], timeZone: "America/Chicago" }, "Wait until"],
  [{ type: "getForecast", place: "Chicago, IL", units: "fahrenheit" }, "Chicago, IL, fahrenheit"],
  [{ type: "logNote", text: "hi" }, "hi"],
])("writes an action's settings in a line: %j", (action, line) => {
  expect(describeParams(action)).toBe(line);
});

it("has words for an action whose result says nothing to a person, and none for the others", () => {
  expect(describeOutcome("postMessage")).toBe("Posted the message");
  expect(describeOutcome("getForecast")).toBeNull();
  expect(describeOutcome("logNote")).toBeNull();
});

const ROOM = "01a252f3-3503-7000-8000-000000000001";
const card = (count: number) => ({ v: 1, blocks: Array.from({ length: count }, () => ({ type: "divider" })) });
it.each([
  [{ room: ROOM, text: "Good morning" }, "Family, Good morning"],
  [{ room: ROOM, text: "Hi", card: card(1) }, "Family, Hi, a card with 1 block"],
  [{ room: ROOM, text: "Hi", card: card(3) }, "Family, Hi, a card with 3 blocks"],
  [{ text: "Hi", card: undefined, room: ROOM }, "Family, Hi"],
  [{ room: "01a252f3-3503-7000-8000-000000000002", text: "Hi" }, "a chat room, Hi"],
])("writes a post with its room's name and no card JSON: %j", (params, line) => {
  expect(describeParams({ type: "postMessage", ...params }, (id) => (id === ROOM ? "Family" : undefined))).toBe(line);
});

it("writes a mail step without its mailbox's id or address", () => {
  const mailbox = "01a252f3-3507-7000-8000-000000000001";
  expect(describeParams({ type: "getNewEmail", mailbox })).toBe("a mailbox");
  expect(describeParams({ type: "searchEmail", mailbox, query: "from:school.example", max: 25 })).toBe("a mailbox, from:school.example, 25");
});
