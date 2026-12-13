// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MessageText from "./MessageText";

afterEach(cleanup);

function show(body: string): HTMLElement {
  const { container } = render(
    <ChakraProvider value={defaultSystem}>
      <MessageText body={body} />
    </ChakraProvider>,
  );
  return container;
}

/** Everything the supported set does not allow. */
const UNSUPPORTED = "h1, h2, b, i, img, table, hr, input, script, a, strong, em, del, code, pre, blockquote, ul, ol";

describe("supported Markdown", () => {
  it.each([
    ["**b**", "strong"],
    ["*i*", "em"],
    ["~~s~~", "del"],
    ["`c`", "code"],
    ["> q", "blockquote"],
    ["- a", "ul"],
    ["1. a", "ol"],
    ["```\ncode\n```", "pre"],
  ])("renders %s", (body, tag) => {
    expect(show(body).querySelector(tag)).not.toBeNull();
  });

  it("keeps a single line break", () => {
    expect(show("a\nb").querySelectorAll("br")).toHaveLength(1);
  });

  it("renders a half-streamed answer", () => {
    expect(() => show("**bold and ```ts\nconst")).not.toThrow();
  });
});

describe("unsupported Markdown shows as typed", () => {
  it.each([
    "# Title",
    "<b>hi</b>",
    "![x](https://a.example/p.png)",
    "| a |\n|---|\n| b |",
    "[x](javascript:alert(1))",
  ])("shows %j as it was typed, with no element for it", (body) => {
    const container = show(body);
    expect(container.textContent).toContain(body.split("\n")[0]);
    expect(container.querySelector("h1, b, img, table, a")).toBeNull();
  });

  it.each([
    "---",
    "[x]: https://a.example",
    "![x][r]\n\n[r]: https://a.example/p.png",
    "<script>alert(1)</script>",
    "Text[^1]\n\n[^1]: a note",
    "<div>\nhi\n</div>",
    "| a | b |\n|---|---|\n| c | d |",
  ])("shows %j in full, line breaks included", (body) => {
    const container = show(body);
    const text = Array.from(container.querySelectorAll("p"))
      .map((p) => p.innerHTML.replace(/<br>/g, "\n"))
      .join("\n")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
    expect(text.replace(/\s+/g, " ")).toContain(body.replace(/\s+/g, " ").split("\n\n")[0]);
    expect(container.querySelector(UNSUPPORTED)).toBeNull();
  });

  it("shows a task list's box as text in a list item", () => {
    const container = show("- [ ] milk\n- [x] eggs");
    const items = container.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toBe("[ ] milk");
    expect(items[1]?.textContent).toBe("[x] eggs");
    expect(container.querySelector("input")).toBeNull();
  });

  it("shows an empty task item's box", () => {
    expect(show("- [ ]").querySelector("li")?.textContent).toBe("[ ]");
  });

  it("keeps two unsupported blocks apart", () => {
    const paragraphs = Array.from(show("# a\n# b\n\n---\n\n[x]: https://a.example").querySelectorAll("p"));
    expect(paragraphs.map((p) => p.textContent)).toEqual(["# a", "# b", "---", "[x]: https://a.example"]);
  });

  it("keeps the line breaks around inline HTML", () => {
    const container = show("one\n<b>x</b>\ntwo");
    expect(container.querySelectorAll("br")).toHaveLength(2);
    expect(container.textContent).toBe("one\n<b>x</b>\ntwo");
  });

  it("shows unsupported nodes inside quotes, lists, emphasis and links", () => {
    const container = show("> # q\n\n- ![x](https://a.example/p.png)\n\n**bold ![y](https://a.example/q.png)**\n\n[![z](https://a.example/r.png)](https://b.example)");
    expect(container.querySelector("img, h1")).toBeNull();
    expect(container.querySelector("blockquote")?.textContent).toContain("# q");
    expect(container.querySelector("li")?.textContent).toContain("![x](https://a.example/p.png)");
    expect(container.querySelector("strong")?.textContent).toContain("![y](https://a.example/q.png)");
    expect(container.querySelector("a")?.textContent).toBe("![z](https://a.example/r.png)");
  });
});

describe("links", () => {
  it("opens a safe link in a new tab", () => {
    const link = show("[x](https://a.example/p)").querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://a.example/p");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it.each([
    ["[x](mailto:a@b.example)", "mailto:a@b.example"],
    ["[x](HTTPS://a.example/)", "https://a.example/"],
    ["see https://a.example/x now", "https://a.example/x"],
    ["see www.a.example now", "http://www.a.example/"],
    ["write a@b.example now", "mailto:a@b.example"],
  ])("links %s", (body, href) => {
    expect(show(body).querySelector("a")?.getAttribute("href")).toBe(href);
  });

  it.each([
    "[x](javascript:alert(1))",
    "[x](JaVaScRiPt:alert(1))",
    "[x]( javascript:alert(1))",
    "[x](<\u0001javascript:alert(1)>)",
    "[x](&#106;avascript:alert(1))",
    "[x](&#x6A;avascript:alert(1))",
    "[x](java&#9;script:alert(1))",
    "[x](\\javascript:alert(1))",
    "[x](data:text/html;base64,AAAA)",
    "[x](vbscript:msgbox)",
    "[x](/relative/path)",
    "[x](#anchor)",
    "[x](//evil.example/p)",
    "[x](page.html)",
    "[x][r]\n\n[r]: javascript:alert(1)",
    "[**x**](javascript:alert(1))",
  ])("shows %j as typed", (body) => {
    const container = show(body);
    expect(container.querySelector("a, strong")).toBeNull();
    expect(container.textContent).toContain(body.split("\n")[0]);
  });
});

describe("line breaks", () => {
  it("never shows one typed line break as two", () => {
    const paragraph = show("a\nb").querySelector("p");
    expect(paragraph?.querySelectorAll("br")).toHaveLength(1);
    // A "\n" left after the <br> shows as a second break wherever the paragraph keeps white space.
    expect(paragraph ? getComputedStyle(paragraph).whiteSpace : "").not.toMatch(/pre/);
  });

  it("keeps the lines and the runs of spaces of a block shown as typed, as typed", () => {
    const paragraph = show("<div>\n  hi  there\n</div>").querySelector("p");
    // The paragraph keeps its own white space, so the typed "\n" is the one break: no <br> beside it.
    expect(paragraph?.querySelectorAll("br")).toHaveLength(0);
    expect(paragraph?.textContent).toBe("<div>\n  hi  there\n</div>");
    expect(paragraph ? getComputedStyle(paragraph).whiteSpace : "").toBe("pre-wrap");
  });

  it("keeps a tab as a tab", () => {
    expect(show("<div>\n\thi\n</div>").querySelector("p")?.textContent).toBe("<div>\n\thi\n</div>");
  });

  it.each([
    "<div>\n  hi  there\n</div>",
    "| a  | b |\n|----|---|\n|  c | d |",
    "- <div>\n      hi\n  </div>",
    "- [ ] a\n\n  <div>\n      hi\n  </div>",
    "-\t<div>\n\thi",
    "> <div>\n>   hi\n> </div>",
    "a ![x](https://a.example/p.png)  b",
  ])("holds no no-break space that was not typed in %j", (body) => {
    expect(show(body).textContent).not.toContain("\u00a0");
  });

  it("keeps the line breaks of typed text inside a line of text", () => {
    const paragraph = show("one <a\nhref>  two").querySelector("p");
    expect(paragraph?.querySelectorAll("br").length).toBeGreaterThanOrEqual(1);
    expect(paragraph ? getComputedStyle(paragraph).whiteSpace : "").not.toMatch(/pre/);
  });
});

describe("the indent a list item takes off later lines", () => {
  it("is the marker's width, in a task item too", () => {
    const text = (body: string) => show(body).querySelector("li")?.textContent?.replace(/\n/g, "");
    expect(text("- <div>\n      hi\n  </div>")).toBe("<div>    hi</div>");
    // The paragraph starts after the box, but the indent is the marker's.
    expect(text("- [ ] a\n\n  <div>\n      hi\n  </div>")).toBe("[ ] a<div>    hi</div>");
  });

  it("counts a tab after the marker, and a tab on a later line, as the spaces they stand for", () => {
    expect(show("-\t<div>\n\thi").querySelector("li")?.textContent?.replace(/\n/g, "")).toBe("<div>hi");
    expect(show("-\t<div>\n\t\thi").querySelector("li")?.textContent?.replace(/\n/g, "")).toBe("<div>\thi");
  });
});

describe("what the box and the fence show", () => {
  it("puts a task item's box in the same paragraph as its first text", () => {
    const item = show("- [ ] # h").querySelector("li");
    expect(item?.querySelectorAll("p").length ?? 0).toBeLessThanOrEqual(1);
    expect(item?.textContent).toBe("[ ] # h");
  });

  it.each(["```\n```", "```ts\n```", "~~~\n~~~"])("shows the empty fence %j as typed", (body) => {
    const container = show(body);
    expect(container.querySelector("pre")).toBeNull();
    expect(container.textContent?.replace(/\n/g, "")).toBe(body.replace(/\n/g, ""));
  });

  it("still renders a fence with something in it", () => {
    expect(show("```\nx\n```").querySelector("pre")?.textContent).toBe("x\n");
  });
});

describe("a quote's or list's own prefix", () => {
  it("does not show a quote's marker twice", () => {
    const quote = show("> | a |\n> |---|").querySelector("blockquote");
    expect(quote?.textContent?.replace(/\n/g, "")).toBe("| a ||---|");
  });

  it("does not show a list item's indent or a nested quote's markers twice", () => {
    const item = show("- <div>\n  hi\n  </div>").querySelector("li");
    expect(item?.textContent?.replace(/\n/g, "")).toBe("<div>hi</div>");
    const nested = show("> - <div>\n>   hi\n>   </div>").querySelector("li");
    expect(nested?.textContent?.replace(/\n/g, "")).toBe("<div>hi</div>");
  });

  it("never removes a character that was typed as content", () => {
    const quote = show("> <div>\n> > x\n> </div>").querySelector("blockquote");
    expect(quote?.textContent?.replace(/\n/g, "")).toBe("<div>> x</div>");
  });
});

// Unwinding a stack overflow takes a busy CI machine seconds.
describe("deep nesting", { timeout: 30_000 }, () => {
  const NESTED = ["- ".repeat(1000), "> ".repeat(3000), "1. ".repeat(3000), "> - ".repeat(1000)].map((s) => s + "x");

  it.each(NESTED)("shows %#: the body as plain text, and the next message still shows", (body) => {
    expect(body.length).toBeLessThanOrEqual(16_000);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { container } = render(
      <ChakraProvider value={defaultSystem}>
        <MessageText body={body} />
        <MessageText body="**next**" />
      </ChakraProvider>,
    );
    log.mockRestore();
    expect(container.textContent).toContain(body);
    expect(container.querySelector("strong")?.textContent).toBe("next");
  });

  it("logs nothing that holds the message's text", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("> ".repeat(3000) + "secret");
    const logged = JSON.stringify(log.mock.calls.map((call) => call.map(String)));
    log.mockRestore();
    expect(logged).not.toContain("secret");
  });

  it("recovers when the body changes from too deep to fine", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ui = (body: string) => (
      <ChakraProvider value={defaultSystem}>
        <MessageText body={body} />
      </ChakraProvider>
    );
    const { container, rerender } = render(ui("> ".repeat(3000) + "x"));
    expect(container.querySelector("blockquote")).toBeNull();
    rerender(ui("**fine**"));
    log.mockRestore();
    expect(container.querySelector("strong")?.textContent).toBe("fine");
  });

  it("renders nesting just under the limit in good time", () => {
    const start = performance.now();
    const container = show("1. ".repeat(700) + "x");
    expect(container.querySelector("ol")).not.toBeNull();
    // About 140 ms on a quiet machine: this catches it growing out of hand, not a slow one.
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe("a typed block keeps its lines wherever it sits", () => {
  /** The element that holds the text node with `needle`: what decides how that text is laid out. */
  function holderOf(container: HTMLElement, needle: string): HTMLElement | null {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.textContent?.includes(needle)) return node.parentElement;
    }
    return null;
  }

  it.each([
    ["at the top level", "<div>\n  hi  x\n</div>"],
    ["in a quote", "> <div>\n>   hi  x\n> </div>"],
    ["in a tight item", "- <div>\n    hi  x\n  </div>"],
    ["in a tight item after a tab", "-\t<div>\n\thi  x"],
    ["in a loose item", "- a\n\n  <div>\n    hi  x\n  </div>\n\n- b"],
    ["in a nested item", "- a\n  - <div>\n      hi  x\n    </div>"],
    ["in a numbered item", "1. <div>\n   hi  x\n   </div>"],
    ["in a task item", "- [ ] a\n\n  <div>\n    hi  x\n  </div>"],
  ])("%s", (_where, body) => {
    const holder = holderOf(show(body), "hi");
    expect(holder).not.toBeNull();
    expect(holder ? getComputedStyle(holder).whiteSpace : "").toBe("pre-wrap");
    // The break is the typed "\n" alone.
    expect(holder?.querySelectorAll("br")).toHaveLength(0);
  });

  it("leaves other text in the same item as it was", () => {
    const container = show("- a\n  b\n  <div>\n    hi\n  </div>");
    const holder = holderOf(container, "a");
    expect(holder ? getComputedStyle(holder).whiteSpace : "").not.toMatch(/pre/);
  });
});
