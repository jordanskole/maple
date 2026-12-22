import { describe, expect, it } from "vitest";
import { MailIdsSchema, MAX_MAIL_IDS } from "./household.js";

describe("MailIdsSchema", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `id-${i}`);

  it(`accepts ${MAX_MAIL_IDS} ids`, () => {
    expect(MAX_MAIL_IDS).toBe(500);
    expect(MailIdsSchema.safeParse({ ids: ids(500), hasMore: true }).success).toBe(true);
  });

  it("refuses more", () => {
    expect(MailIdsSchema.safeParse({ ids: ids(501), hasMore: true }).success).toBe(false);
  });
});
