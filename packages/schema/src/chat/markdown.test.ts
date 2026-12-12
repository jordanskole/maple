import { describe, expect, it } from "vitest";
import { LINK_PROTOCOLS, MARKDOWN_ELEMENTS, MARKDOWN_FOR_AGENTS } from "./markdown.js";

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
