// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { escapeMarkdown, type Card } from "@maple/schema";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import MessageCard from "./MessageCard";
import MessageText from "./MessageText";

afterEach(cleanup);

function show(card: Card): HTMLElement {
  const { container } = render(
    <ChakraProvider value={defaultSystem}>
      <MessageCard card={card} />
    </ChakraProvider>,
  );
  return container;
}

describe("a card", () => {
  it("shows a heading as plain text, outside the page's outline", () => {
    const container = show({ v: 1, blocks: [{ type: "heading", text: "Today" }] });
    expect(screen.getByText("Today")).toBeTruthy();
    expect(container.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
  });

  it("shows text as Markdown, and never raw HTML", () => {
    const container = show({ v: 1, blocks: [{ type: "text", text: "**Dentist** <b>now</b> [x](https://example.com)" }] });
    expect(container.querySelector("strong")?.textContent).toBe("Dentist");
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.com/");
  });

  it("shows each fact's label and value as plain text", () => {
    const container = show({ v: 1, blocks: [{ type: "facts", facts: [{ label: "Where", value: "**Clinic**" }, { label: "When", value: "9:00" }] }] });
    expect(screen.getByText("Where")).toBeTruthy();
    expect(screen.getByText("**Clinic**")).toBeTruthy();
    expect(container.querySelector("strong")).toBeNull();
    expect(screen.getByText("9:00")).toBeTruthy();
  });

  it("shows a list item on each line, as Markdown", () => {
    const container = show({ v: 1, blocks: [{ type: "list", items: ["Milk", "**Eggs**"] }] });
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Milk", "Eggs"]);
    expect(container.querySelector("li strong")?.textContent).toBe("Eggs");
  });

  it("shows nothing for a list with no items", () => {
    const container = show({ v: 1, blocks: [{ type: "heading", text: "Today" }, { type: "list", items: [] }] });
    expect(container.querySelector("ul, ol, li")).toBeNull();
  });

  it("shows a divider as a separator", () => {
    show({ v: 1, blocks: [{ type: "text", text: "a" }, { type: "divider" }, { type: "text", text: "b" }] });
    expect(screen.getByRole("separator")).toBeTruthy();
  });
});

describe("escapeMarkdown with MessageText", () => {
  it.each(["*Dentist* [x](y)", "&amp; <b>hi</b>", "1. first", "# not a heading", "- not a list", "https://example.com", "a_b_c", "~~x~~", "Title\n===", "Title\n---"])(
    "shows %s as typed",
    (typed) => {
      const { container } = render(
        <ChakraProvider value={defaultSystem}>
          <MessageText body={escapeMarkdown(typed)} />
        </ChakraProvider>,
      );
      expect(container.textContent).toBe(typed);
      expect(container.querySelector("strong, em, del, ul, ol, li, b, h1")).toBeNull();
      // A web address becomes a link whatever is escaped, but it shows what was typed.
      expect(container.querySelector("a")?.textContent ?? null).toBe(typed.startsWith("https:") ? typed : null);
    },
  );

  it("keeps a value with a blank line inside the list item it was put in, with the gap", () => {
    const { container } = render(
      <ChakraProvider value={defaultSystem}>
        <MessageText body={`- ${escapeMarkdown("Piano\n\n    Bring books")}\n- Dentist`} />
      </ChakraProvider>,
    );
    const items = [...container.querySelectorAll("li")];
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/^Piano\n\u00a0\n\s*Bring books$/);
    expect(items[0]!.querySelectorAll("br")).toHaveLength(2);
    expect(container.querySelector("pre")).toBeNull();
  });
});
