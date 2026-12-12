import { describe, expect, it } from "vitest";
import { eventIdAt, eventIdFloor, timeOfEventId } from "./ids.js";

const at = new Date("2026-12-12T14:30:15.123Z");

describe("event ids", () => {
  it("keeps the millisecond", () => expect(timeOfEventId(eventIdAt(at))).toEqual(at));
  it("sorts by time", () => expect(eventIdAt(new Date(1000)) < eventIdAt(new Date(1001))).toBe(true));
  it("has a floor below every id of that millisecond", () => {
    expect(eventIdFloor(at) <= eventIdAt(at)).toBe(true);
    expect(eventIdFloor(at) > eventIdAt(new Date(at.getTime() - 1))).toBe(true);
  });
  it("refuses a v4 id", () => expect(() => timeOfEventId(crypto.randomUUID())).toThrow());
  it("makes ids that are valid UUIDs, and different each time", () => {
    const id = eventIdAt(at);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(eventIdAt(at)).not.toBe(id);
  });
  it("reads the time of the floor", () => expect(timeOfEventId(eventIdFloor(at))).toEqual(at));
});
