import { describe, expect, it } from "vitest";
import { newMailQuery } from "./search.js";

describe("newMailQuery", () => {
  it("wraps the search so an OR can't escape the period", () => {
    const q = newMailQuery(
      "from:a OR from:b",
      new Date(10_000_500),
      new Date(20_000_500),
    );
    expect(q).toBe(
      "(from:a OR from:b) after:9999 before:20002 -in:sent -in:drafts -in:chats",
    );
  });
  it("leaves out the search when blank", () => {
    expect(newMailQuery("  ", new Date(10_000_000), new Date(20_000_000))).toBe(
      "after:9999 before:20001 -in:sent -in:drafts -in:chats",
    );
    expect(
      newMailQuery(undefined, new Date(10_000_000), new Date(20_000_000)),
    ).toMatch(/^after:/);
  });
});
