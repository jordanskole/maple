import { describe, expect, it } from "vitest";
import { isSafeSearch } from "./mail-search.js";

describe("isSafeSearch", () => {
  it.each(["a)", "(a", '"a', "a } OR {b", ")("])("refuses %s", (q) => {
    expect(isSafeSearch(q)).toBe(false);
  });
  it.each(["from:a OR from:b", "(from:a) has:attachment", '"field trip"'])("accepts %s", (q) => {
    expect(isSafeSearch(q)).toBe(true);
  });
});
