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
