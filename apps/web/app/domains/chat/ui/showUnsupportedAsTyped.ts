import { LINK_PROTOCOLS } from "@maple/schema";
import type { Nodes, Paragraph, PhrasingContent, Root, Text } from "mdast";
import { SKIP, visit } from "unist-util-visit";

/** Nodes with no place in the supported set, shown as the text that was typed. */
const SHOWN_AS_TYPED: ReadonlySet<Nodes["type"]> = new Set<Nodes["type"]>([
  "html",
  "image",
  "imageReference",
  "linkReference",
  "heading",
  "table",
  "thematicBreak",
  "definition",
  "footnoteDefinition",
  "footnoteReference",
]);

/** Nodes that sit inside a line of text. The rest are blocks, and keep a paragraph to themselves. */
const PHRASING: ReadonlySet<Nodes["type"]> = new Set<Nodes["type"]>(["image", "imageReference", "linkReference", "footnoteReference"]);

/** Parents whose children are inline. */
const INLINE_PARENTS: ReadonlySet<Nodes["type"]> = new Set<Nodes["type"]>(["paragraph", "emphasis", "strong", "delete", "link", "tableCell"]);

/** The address as a browser would read it, or nothing if it is not one a link may open. */
export function safeHref(url: string): string | undefined {
  try {
    // `new URL` drops leading control characters and tabs the way a browser does, and has no base: a relative address throws.
    const parsed = new URL(url);
    return LINK_PROTOCOLS.some((protocol) => protocol === parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** The lines as text inside a line of text, with a break between them. Spaces stay as typed, though a browser folds them. */
function inlineNodes(lines: string[]): PhrasingContent[] {
  return lines.flatMap((line, i): PhrasingContent[] => {
    const text: Text = { type: "text", value: line };
    return i === 0 ? [text] : [{ type: "break" }, text];
  });
}

/** A block as one paragraph that keeps its own lines and spaces, so the text is exactly what was typed. */
function blockParagraph(lines: string[]): Paragraph {
  return {
    type: "paragraph",
    // One text node a line, and the line ends apart: mdast-util-to-hast trims the spaces next to a line end inside a text node.
    children: lines.flatMap((line, i): Text[] => [...(i === 0 ? [] : [{ type: "text" as const, value: "\n" }]), { type: "text", value: line }]),
    data: { hProperties: { style: "white-space: pre-wrap" } },
  };
}

/** How many columns a list marker and the spaces after it take: where the item's content starts. */
function markerWidth(firstLine: string): number {
  const marker = /^(?:[-*+]|\d{1,9}[.)])/.exec(firstLine)?.[0] ?? "";
  let column = marker.length;
  for (const char of firstLine.slice(marker.length)) {
    if (char === " ") column += 1;
    else if (char === "\t") column += 4 - (column % 4);
    else break;
  }
  // Five or more spaces start an indented code block: the content starts one space after the marker.
  return column - marker.length > 4 ? marker.length + 1 : column;
}

/** Takes `width` columns of indent off a line. A tab that reaches past them leaves the spaces it has over. */
function stripIndent(line: string, width: number): string {
  let column = 0;
  for (let i = 0; i < line.length && column < width; i++) {
    if (line[i] === " ") column += 1;
    else if (line[i] === "\t") {
      const next = column + 4 - (column % 4);
      if (next > width) return " ".repeat(next - width) + line.slice(i + 1);
      column = next;
    } else return line.slice(i);
    if (column >= width) return line.slice(i + 1);
  }
  return line;
}

/** Replaces what the supported set leaves out with the text that was typed. Runs after `remark-gfm` and `remark-breaks`: its text is not for them. */
export default function showUnsupportedAsTyped() {
  return (tree: Root, file: { toString(): string }) => {
    const source = file.toString();
    const parents = new WeakMap<Nodes, Nodes | undefined>();
    visit(tree, (node, _index, parent) => void parents.set(node, parent));

    /** What the quotes and list items around a node add to each of its later lines. Never anything else. */
    function containerPrefixes(node: Nodes): ((line: string) => string)[] {
      const strippers: ((line: string) => string)[] = [];
      for (let up = parents.get(node); up !== undefined; up = parents.get(up)) {
        if (up.type === "blockquote") strippers.unshift((line) => line.replace(/^ {0,3}> ?/, ""));
        if (up.type === "listItem") {
          // The marker only: a task item's first paragraph starts after its box.
          const { start, end } = up.position ?? {};
          const marker = start?.offset === undefined || end?.offset === undefined ? "" : source.slice(start.offset, end.offset).split(/\r?\n/)[0] ?? "";
          const width = markerWidth(marker);
          strippers.unshift((line) => stripIndent(line, width));
        }
      }
      return strippers;
    }

    function typedLines(node: Nodes): string[] {
      const { start, end } = node.position ?? {};
      if (start?.offset === undefined || end?.offset === undefined) return [];
      const lines = source.slice(start.offset, end.offset).replace(/\r?\n$/, "").split(/\r?\n/);
      const strippers = containerPrefixes(node);
      return lines.map((line, i) => (i === 0 ? line : strippers.reduce((rest, strip) => strip(rest), line)));
    }

    visit(tree, (node, index, parent) => {
      if (node.type === "listItem" && node.checked !== null && node.checked !== undefined) {
        const lines = typedLines(node);
        const box = /^(?:[-*+]|\d{1,9}[.)])[ \t]+(\[[ xX]\])/.exec(lines[0] ?? "")?.[1] ?? (node.checked ? "[x]" : "[ ]");
        node.checked = null;
        const first = node.children[0];
        const boxText: Text = { type: "text", value: first?.type === "paragraph" ? `${box} ` : box };
        if (first?.type === "paragraph") first.children.unshift(boxText);
        else node.children.unshift({ type: "paragraph", children: [boxText] });
        return undefined;
      }

      const unsafeLink = node.type === "link" && safeHref(node.url) === undefined;
      if (node.type === "link" && !unsafeLink) {
        node.url = safeHref(node.url) ?? "";
        return undefined;
      }
      // An empty fence has nothing to show, so its typed characters would vanish.
      const emptyFence = node.type === "code" && node.value === "";
      if (!unsafeLink && !emptyFence && !SHOWN_AS_TYPED.has(node.type)) return undefined;
      if (parent === undefined || index === undefined) return undefined;

      const lines = typedLines(node);
      const inline = unsafeLink || PHRASING.has(node.type) || (node.type === "html" && INLINE_PARENTS.has(parent.type));
      if (inline) {
        const typed = inlineNodes(lines);
        parent.children.splice(index, 1, ...typed);
        return [SKIP, index + typed.length];
      }
      parent.children[index] = blockParagraph(lines);
      // A tight item would lose the paragraph, and its style, leaving bare text. A spread one keeps it.
      if (parent.type === "listItem") parent.spread = true;
      return SKIP;
    });
  };
}
