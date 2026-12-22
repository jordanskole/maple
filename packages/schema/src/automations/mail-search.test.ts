import { describe, expect, it } from "vitest";
import { isSafeSearch } from "./mail-search.js";

describe("isSafeSearch", () => {
  it.each(["a)", "(a", '"a', "a } OR {b", ")("])("refuses %s", (q) => {
    expect(isSafeSearch(q)).toBe(false);
  });
  it.each(["from:a OR from:b", "(from:a) has:attachment", '"field trip"', 'subject:"(no subject)"', '"field trip (rescheduled)"', '"(a)"'])("accepts %s", (q) => {
    expect(isSafeSearch(q)).toBe(true);
  });

  // Counted without quotes these balance, but wrapped as `(<q>) after:…` the person's `)` would close our group.
  it.each(['"(" a) OR (b ")"', '"(a" b', 'a ")"', 'a) OR (b'])("refuses a bracket inside quotes: %s", (q) => {
    expect(isSafeSearch(q)).toBe(false);
  });
  it.each(['"a" "b', '{{steps.mail.count}}'])("refuses an unclosed quote or braces: %s", (q) => {
    expect(isSafeSearch(q)).toBe(false);
  });
  it('accepts brackets around quoted phrases: ("field trip" OR "permission slip") has:attachment', () => {
    expect(isSafeSearch('("field trip" OR "permission slip") has:attachment')).toBe(true);
  });
});
