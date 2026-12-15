import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineEvent, EVENT_TYPE_PATTERN } from "./events.js";

const data = z.object({});

describe("defineEvent", () => {
  it("accepts Product.Subject.Verb names", () => {
    expect(defineEvent({ type: "Mail.Dates.Extracted", label: "Dates found", description: "d", data }).type).toBe(
      "Mail.Dates.Extracted",
    );
    expect(EVENT_TYPE_PATTERN.test("Mail.Dates.Extracted")).toBe(true);
  });

  it.each(["mail.dates.extracted", "Mail.Dates", "Mail.Dates.Extracted.Again"])(
    "rejects %s",
    (type) => {
      expect(() => defineEvent({ type, label: "Dates found", description: "d", data })).toThrow();
    },
  );
});
