import { z } from "zod";
import { describe, expect, it } from "vitest";
import { fieldsWithFormat, SETTING_FORMATS } from "./json-schema.js";

describe("fieldsWithFormat", () => {
  const params = z.object({
    from: z.uuid().meta({ format: SETTING_FORMATS.mailbox }),
    to: z.uuid().meta({ format: SETTING_FORMATS.mailbox }),
    room: z.uuid().meta({ format: SETTING_FORMATS.room }),
    text: z.string(),
  });

  it("names the fields with that format, in order", () => {
    expect(fieldsWithFormat(params, SETTING_FORMATS.mailbox)).toEqual(["from", "to"]);
    expect(fieldsWithFormat(params, SETTING_FORMATS.room)).toEqual(["room"]);
    expect(fieldsWithFormat(params, SETTING_FORMATS.card)).toEqual([]);
  });

  it("throws when JSON Schema can't describe the schema", () => {
    expect(() => fieldsWithFormat(z.object({ at: z.date() }), SETTING_FORMATS.mailbox)).toThrow("can't be read as JSON Schema");
  });

  it("throws when a field with the format is nullable, so the format is under anyOf", () => {
    const nullable = z.object({ mailbox: z.uuid().meta({ format: SETTING_FORMATS.mailbox }).nullable() });
    expect(() => fieldsWithFormat(nullable, SETTING_FORMATS.mailbox)).toThrow("nested where it can't be read");
    // Another format there is no concern of this call.
    expect(fieldsWithFormat(nullable, SETTING_FORMATS.room)).toEqual([]);
  });

  it("throws when the params are a union, so no field is top-level", () => {
    const union = z.union([
      z.object({ kind: z.literal("one"), mailbox: z.uuid().meta({ format: SETTING_FORMATS.mailbox }) }),
      z.object({ kind: z.literal("two"), text: z.string() }),
    ]);
    expect(() => fieldsWithFormat(union, SETTING_FORMATS.mailbox)).toThrow("nested where it can't be read");
  });

  it("throws when the format is inside a list or a nested object", () => {
    const list = z.object({ mailboxes: z.array(z.uuid().meta({ format: SETTING_FORMATS.mailbox })) });
    const nested = z.object({ from: z.object({ mailbox: z.uuid().meta({ format: SETTING_FORMATS.mailbox }) }) });
    expect(() => fieldsWithFormat(list, SETTING_FORMATS.mailbox)).toThrow("nested where it can't be read");
    expect(() => fieldsWithFormat(nested, SETTING_FORMATS.mailbox)).toThrow("nested where it can't be read");
  });

  it("names a top-level field that is optional or nullable around the format", () => {
    const params = z.object({ mailbox: z.uuid().nullable().optional().meta({ format: SETTING_FORMATS.mailbox }) });
    expect(fieldsWithFormat(params, SETTING_FORMATS.mailbox)).toEqual(["mailbox"]);
  });

  it("gives none for a schema with no fields", () => {
    expect(fieldsWithFormat(z.string(), SETTING_FORMATS.mailbox)).toEqual([]);
  });
});
