import { describe, expect, it, vi } from "vitest";
import { EventIdSchema, eventIdAt, eventIdFloor, timeOfEventId } from "./ids.js";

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
  it("takes the variant from its own random digit, not one the next digit also uses", () => {
    const bytes = Uint8Array.from([0x01, 0x23, 0x41, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0, 0x12]);
    const spy = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
      (array as Uint8Array).set(bytes);
      return array;
    });
    try {
      expect(eventIdAt(at).slice(-23)).toBe("-7012-8156-789abcdef012");
    } finally {
      spy.mockRestore();
    }
  });
});

it.each([new Date(-1), new Date(Number.NaN)])("refuses a time that an id can't hold: %s", (time) => {
  expect(() => eventIdAt(time)).toThrow(RangeError);
  expect(() => eventIdFloor(time)).toThrow(RangeError);
});

describe("EventIdSchema", () => {
  it("accepts what eventIdAt and eventIdFloor make", () => {
    expect(EventIdSchema.safeParse(eventIdAt(at)).success).toBe(true);
    expect(EventIdSchema.safeParse(eventIdFloor(at)).success).toBe(true);
  });

  it.each([crypto.randomUUID(), "x", "", eventIdAt(at).toUpperCase()])("refuses %j, and so does timeOfEventId", (id) => {
    expect(EventIdSchema.safeParse(id).success).toBe(false);
    expect(() => timeOfEventId(id)).toThrow();
  });
});
