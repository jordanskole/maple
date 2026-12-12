import { describe, expect, it } from "vitest";
import { findMentions } from "./mentions.js";

describe("findMentions", () => {
  it.each([
    ["@maple hi", ["maple"], ["maple"]],
    ["hey @Maple, dinner?", ["maple"], ["maple"]],
    ["mail bob@maple.com", ["maple"], []],
    ["@mapleleaf", ["maple"], []],
    ["@maple @maple", ["maple"], ["maple"]],
    ["@kid-1-bot and @maple", ["maple", "kid-1-bot"], ["maple", "kid-1-bot"]],
  ])("%s", (body, handles, expected) => {
    expect(findMentions(body, handles)).toEqual(expected);
  });
});

describe("findMentions and code", () => {
  it.each(["`@maple`", "```\n@maple\n```"])("ignores a mention inside code: %j", (body) => {
    expect(findMentions(body, ["maple"])).toEqual([]);
  });

  it("still finds a mention beside code, and in an unclosed fence", () => {
    expect(findMentions("run `ls` @maple", ["maple"])).toEqual(["maple"]);
    expect(findMentions("```\n@maple", ["maple"])).toEqual(["maple"]);
  });
});
