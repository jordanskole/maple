import { LINK_PROTOCOLS } from "@maple/schema";
import type { Nodes, PhrasingContent, Root, Text } from "mdast";
import { SKIP, visit } from "unist-util-visit";

/** Nodes with no place in the supported set, shown as the text that was typed. */
const SHOWN_AS_TYPED: ReadonlySet<string> = new Set([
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
const PHRASING: ReadonlySet<string> = new Set(["image", "imageReference", "linkReference", "footnoteReference"]);

/** Parents whose children are inline. */
const INLINE_PARENTS: ReadonlySet<string> = new Set(["paragraph", "emphasis", "strong", "delete", "link", "tableCell"]);

/** The address as a browser would read it, or nothing if it is not one a link may open. */
export function safeHref(url: string): string | undefined {
  try {
    // `new URL` drops leading control characters and tabs the way a browser does, and has no base: a relative address throws.
    const parsed = new URL(url);
    return (LINK_PROTOCOLS as readonly string[]).includes(parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** Spaces that start a line or follow another space would collapse on screen, so they become no-break spaces. */
function keepSpaces(line: string): string {
  return line
    .replace(/\t/g, "    ")
    .replace(/^ +| {2,}/g, (run) => " ".repeat(run.length));
}

/** The lines as text with a break between them. The breaks are made here, not left as "\n" for `remark-breaks`. */
function typedNodes(lines: string[]): PhrasingContent[] {
  return lines.flatMap((line, i): PhrasingContent[] => {
    const text: Text = { type: "text", value: keepSpaces(line) };
    return i === 0 ? [text] : [{ type: "break" }, text];
  });
}

/** Replaces what the supported set leaves out with the text that was typed. Runs after `remark-gfm`. */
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
          const first = up.children[0]?.position?.start;
          const width = first && up.position ? first.column - up.position.start.column : 0;
          strippers.unshift((line) => line.replace(new RegExp(`^ {0,${Math.max(width, 0)}}`), ""));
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

      const typed = typedNodes(typedLines(node));
      const inline = unsafeLink || PHRASING.has(node.type) || (node.type === "html" && INLINE_PARENTS.has(parent.type));
      if (inline) {
        parent.children.splice(index, 1, ...typed);
        return [SKIP, index + typed.length];
      }
      parent.children[index] = { type: "paragraph", children: typed };
      return SKIP;
    });
  };
}
