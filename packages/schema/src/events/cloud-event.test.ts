import { describe, expect, it } from "vitest";
import { CloudEventSchema, createEvent } from "./cloud-event.js";

const input = {
  id: "e1",
  source: "/households/h/test",
  type: "Mail.Dates.Extracted",
  time: "2026-12-12T14:00:00.000Z",
  householdid: "0190a000-0000-7000-8000-000000000001",
  data: { n: 1 },
};

describe("createEvent", () => {
  it("fills in the envelope", () => {
    expect(createEvent(input)).toEqual({ ...input, specversion: "1.0", datacontenttype: "application/json", scope: "household" });
  });

  it.each([{ type: "bad" }, { id: "" }, { householdid: "house-1" }, { time: "yesterday" }])("rejects %j", (bad) => {
    expect(() => createEvent({ ...input, ...bad })).toThrow();
  });
});

describe("CloudEventSchema", () => {
  it("knows only the scopes there are, so a misspelt one is refused", () => {
    expect(CloudEventSchema.safeParse({ ...createEvent(input), scope: "houshold" }).success).toBe(false);
  });

  it("uses attribute names CloudEvents allows", () => {
    for (const name of Object.keys(CloudEventSchema.shape)) expect(name).toMatch(/^[a-z0-9]{1,20}$/);
  });
});

describe("chat attributes", () => {
  it("accepts a room and a principal, and refuses ones that are not UUIDs", () => {
    const ids = { roomid: "0190a000-0000-7000-8000-000000000002", principalid: "0190a000-0000-7000-8000-000000000003" };
    expect(createEvent({ ...input, ...ids })).toMatchObject(ids);
    expect(() => createEvent({ ...input, roomid: "room-1" })).toThrow();
    expect(() => createEvent({ ...input, principalid: "me" })).toThrow();
  });
});
