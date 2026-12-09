import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createEventRegistry, defineEvent, EVENT_TYPE_PATTERN } from "./events.js";
import { eventRegistry } from "./registry-entries.js";

const payload = z.object({});

describe("defineEvent", () => {
  it("accepts Product.Subject.Verb names", () => {
    expect(defineEvent({ type: "Mail.Dates.Extracted", description: "d", payload }).type).toBe(
      "Mail.Dates.Extracted",
    );
    expect(EVENT_TYPE_PATTERN.test("Mail.Dates.Extracted")).toBe(true);
  });

  it.each(["mail.dates.extracted", "Mail.Dates", "Mail.Dates.Extracted.Again"])(
    "rejects %s",
    (type) => {
      expect(() => defineEvent({ type, description: "d", payload })).toThrow();
    },
  );
});

describe("createEventRegistry", () => {
  it("throws on a duplicate event type", () => {
    const a = defineEvent({ type: "Mail.Dates.Extracted", description: "a", payload });
    const b = defineEvent({ type: "Mail.Dates.Extracted", description: "b", payload });
    expect(() => createEventRegistry([a, b])).toThrow(/Mail\.Dates\.Extracted/);
  });

  it("ships no events until the first box registers its own", () => {
    expect([...eventRegistry.keys()]).toEqual([]);
  });
});
