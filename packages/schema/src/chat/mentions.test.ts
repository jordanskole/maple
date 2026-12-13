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
  // Messages are rendered as CommonMark, so these are all code and must not call an agent.
  it.each([
    ["inline span", "`@maple`"],
    ["closed fence", "```\n@maple\n```"],
    ["unclosed fence runs to the end", "```\n@maple"],
    ["tilde fence", "~~~\n@maple\n~~~"],
    ["double-backtick span holding a backtick", "`` a ` @maple ``"],
    ["span across a single line break", "`a\n@maple`"],
    ["four-backtick fence wrapping a three-backtick one", "````\n```\n@maple\n```\n````"],
    ["fence with an info string and a little indent", "  ```js\n@maple\n  ```"],
    ["fence not closed by a shorter run", "````\n@maple\n```"],
    ["fence not closed by the other character", "```\n@maple\n~~~"],
    ["a span after an escaped backslash", "\\\\`@maple`"],
  ])("ignores a mention inside code: %s", (_name, body) => {
    expect(findMentions(body, ["maple"])).toEqual([]);
  });

  // ...and these are not code, so the mention counts.
  it.each([
    ["beside a span", "run `ls` @maple"],
    ["after a closed fence", "```\nls\n```\n@maple"],
    ["after a tilde fence", "~~~\nls\n~~~\n@maple"],
    ["beside an unmatched backtick", "it`s @maple"],
    ["beside runs of different length", "a `` b ` @maple"],
    ["between runs of three that make no fence or span", "x ```\n\n@maple\n\ny ```"],
    ["after a span cut by a blank line", "`a\n\n@maple`"],
    ["after a backtick fence whose info string has a backtick", "```a`b\n@maple"],
    ["after an escaped backtick", "\\`@maple"],
    ["between escaped backticks", "\\`@maple\\`"],
    ["after an escaped backslash and an escaped backtick", "\\\\\\`@maple`"],
    ["after text that only looks like a fence mid-line", "a ```\n\n@maple"],
  ])("finds a mention that is not in code: %s", (_name, body) => {
    expect(findMentions(body, ["maple"])).toEqual(["maple"]);
  });
});

describe("findMentions with Windows line endings", () => {
  it.each([
    ["a closed fence", "```\r\n@maple\r\n```"],
    ["a span across one line break", "`a\r\n@maple`"],
  ])("ignores a mention inside code: %s", (_name, body) => {
    expect(findMentions(body, ["maple"])).toEqual([]);
  });

  it.each([
    ["after a closed fence", "```\r\nx\r\n```\r\n@maple"],
    ["after a span cut by a blank line", "`a\r\n\r\n@maple`"],
  ])("finds a mention that is not in code: %s", (_name, body) => {
    expect(findMentions(body, ["maple"])).toEqual(["maple"]);
  });
});
