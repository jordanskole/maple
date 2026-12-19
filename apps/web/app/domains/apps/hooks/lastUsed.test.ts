import { expect, it } from "vitest";
import { lastUsed } from "./lastUsed";

const NOW = new Date("2026-12-19T12:00:00.000Z");
const ago = ({ days = 0, hours = 0, minutes = 0 }) => new Date(NOW.getTime() - ((days * 24 + hours) * 60 + minutes) * 60_000).toISOString();

it.each([
  ["never", null, "Never used"],
  ["just now", ago({}), "Used in the last hour"],
  ["12 minutes ago", ago({ minutes: 12 }), "Used in the last hour"],
  ["by a clock that runs ahead", ago({ minutes: -3 }), "Used in the last hour"],
  ["59 minutes ago", ago({ minutes: 59 }), "Used in the last hour"],
  ["an hour ago", ago({ hours: 1, minutes: 10 }), "Used about 1 hour ago"],
  ["5 hours ago", ago({ hours: 5, minutes: 50 }), "Used about 5 hours ago"],
  ["a day ago", ago({ hours: 30 }), "Used about 1 day ago"],
  ["3 weeks ago", ago({ days: 21 }), "Used about 21 days ago"],
  ["long ago", ago({ days: 45 }), "Last used Nov 4, 2026"],
])("words an app used %s", (_name, at, text) => {
  expect(lastUsed(at, NOW)).toBe(text);
});
