import { describe, expect, it } from "vitest";
import { escapeMarkdown, LINK_PROTOCOLS, MARKDOWN_ELEMENTS, MARKDOWN_FOR_AGENTS, unescapeMarkdown } from "./markdown.js";

describe("the Markdown a message may use", () => {
  it("allows no image, heading, table or raw-HTML element", () => {
    for (const unsafe of ["img", "h1", "h2", "table", "script", "iframe"]) expect(MARKDOWN_ELEMENTS).not.toContain(unsafe);
  });

  it("opens only web and mail links", () => {
    expect(LINK_PROTOCOLS).toEqual(["http:", "https:", "mailto:"]);
    expect(LINK_PROTOCOLS).not.toContain("javascript:");
  });

  it("tells agents in one sentence", () => {
    expect(MARKDOWN_FOR_AGENTS.match(/\./g)).toHaveLength(1);
    for (const word of ["images", "headings", "tables", "HTML"]) expect(MARKDOWN_FOR_AGENTS).toContain(word);
  });
});

describe("escapeMarkdown", () => {
  it("backslash-escapes every character the supported set gives meaning to", () => {
    expect(escapeMarkdown("\\ * _ ` [ ] ( ) # + - = . ! > | ~ <")).toBe("\\\\ \\* \\_ \\` \\[ \\] \\( \\) \\# \\+ \\- \\= \\. \\! \\> \\| \\~ \\<");
  });

  it("escapes an ampersand, so a typed entity such as &amp; shows as typed", () => {
    expect(escapeMarkdown("&amp; Tom & Jerry")).toBe("\\&amp; Tom \\& Jerry");
  });

  it("keeps a typed web address from becoming a link, which a backslash inside it cannot do", () => {
    expect(escapeMarkdown("https://example.com")).toBe("https\\://example\\.com");
    expect(escapeMarkdown("at 9:00, see C:\\x")).toBe("at 9:00, see C:\\\\x");
  });

  it("leaves plain text, digits and newlines alone", () => {
    expect(escapeMarkdown("Dentist at 9 AM\nroom 4")).toBe("Dentist at 9 AM\nroom 4");
  });

  it("turns bold, a link and a quote into text", () => {
    expect(escapeMarkdown("**hi** [a](https://x.y)")).toBe("\\*\\*hi\\*\\* \\[a\\]\\(https\\://x\\.y\\)");
    expect(escapeMarkdown("> quoted")).toBe("\\> quoted");
  });

  it.each([
    ["Piano\n\nBring books", "Piano\n\u00a0\nBring books"],
    ["Piano\r\n \t\r\nBring books", "Piano\r\n\u00a0\r\nBring books"],
    ["\nPiano", "\u00a0\nPiano"],
  ])("keeps a blank line in %j from ending the list item or paragraph it goes into", (typed, escaped) => {
    expect(escapeMarkdown(typed)).toBe(escaped);
  });

  it("leaves an empty or blank text of one line alone", () => {
    expect(escapeMarkdown("")).toBe("");
    expect(escapeMarkdown("  ")).toBe("  ");
  });
});

describe("unescapeMarkdown", () => {
  it.each(["Dentist (Dr. A)", "\\ * _ ` [ ] ( ) # + - = . ! > | ~ < &", "https://example.com", "C:\\\\x", "Title\n==="])("gives back %j after escaping", (typed) => {
    expect(unescapeMarkdown(escapeMarkdown(typed))).toBe(typed);
  });

  it("drops a backslash only where Markdown does: before punctuation", () => {
    expect(unescapeMarkdown("a\\, b")).toBe("a, b");
    expect(unescapeMarkdown("C:\\x and \\é\\")).toBe("C:\\x and \\é\\");
  });
});
