import { describe, expect, it } from "vitest";
import { ResultObjectSchema, ResultValueSchema } from "./result-value.js";

describe("ResultValueSchema", () => {
  it.each([["a"], [1.5], [false], [null], [[]], [[1, ["a", null]]], [{}], [{ a: { b: [{ c: 1 }] } }]])("keeps %j as it is", (value) => {
    expect(ResultValueSchema.parse(value)).toEqual(value);
  });

  it("reads undefined inside a value as JSON writes it: no field, and null in a list", () => {
    const parsed = ResultValueSchema.parse({ a: 1, b: undefined, c: { d: undefined }, e: [undefined, 1] });
    expect(parsed).toStrictEqual({ a: 1, c: {}, e: [null, 1] });
  });

  it("refuses what JSON can't hold", () => {
    for (const value of [undefined, new Date(0), Number.NaN, () => 1, { a: [new Date(0)] }]) expect(ResultValueSchema.safeParse(value).success).toBe(false);
  });
});

describe("ResultObjectSchema", () => {
  it("takes an object, and nothing else", () => {
    expect(ResultObjectSchema.parse({ a: 1, b: undefined })).toStrictEqual({ a: 1 });
    for (const value of ["text", 1, null, undefined, ["a"]]) expect(ResultObjectSchema.safeParse(value).success).toBe(false);
  });
});
