import { describe, expect, it } from "vitest";
import { AutomationInstanceStatusSchema, StoredEventSchema } from "./stored-event.js";

const event = {
  id: "019b0000-0000-7000-8000-000000000001",
  type: "Maple.Test.Triggered",
  householdId: "019b0000-0000-7000-8000-000000000002",
  occurredAt: "2026-12-08T10:00:00.000Z",
  payload: { note: "hi" },
};

describe("StoredEventSchema", () => {
  it("parses a valid event", () => {
    expect(StoredEventSchema.parse(event)).toEqual(event);
  });

  it("rejects a type that is not Product.Subject.Verb", () => {
    expect(StoredEventSchema.safeParse({ ...event, type: "bad" }).success).toBe(false);
  });

  it("rejects a household id that is not a UUID", () => {
    expect(StoredEventSchema.safeParse({ ...event, householdId: "house-1" }).success).toBe(false);
  });
});

describe("AutomationInstanceStatusSchema", () => {
  it("accepts running, done and failed only", () => {
    expect(AutomationInstanceStatusSchema.options).toEqual(["running", "done", "failed"]);
  });
});
