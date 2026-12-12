import { Box } from "@chakra-ui/react";
import { LINK_PROTOCOLS, MARKDOWN_ELEMENTS } from "@maple/schema";
import type { Nodes, Root, Text } from "mdast";
import { memo, type ComponentProps } from "react";
import Markdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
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
const INLINE_PARENTS: ReadonlySet<string> = new Set([
  "paragraph",
  "emphasis",
  "strong",
  "delete",
  "link",
  "tableCell",
]);

/** The address as a browser would read it, or nothing if it is not one a link may open. */
function safeHref(url: string): string | undefined {
  try {
    // `new URL` drops leading control characters and tabs the way a browser does, and has no base: a relative address throws.
    const parsed = new URL(url);
    return (LINK_PROTOCOLS as readonly string[]).includes(parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

function textOf(value: string): Text {
  return { type: "text", value };
}

/** Replaces what the supported set leaves out with the text that was typed. Runs before `remark-breaks`. */
function remarkShowAsTyped() {
  return (tree: Root, file: { toString(): string }) => {
    const source = file.toString();
    const typed = (node: Nodes): string => {
      const { start, end } = node.position ?? {};
      if (start?.offset === undefined || end?.offset === undefined) return "";
      return source.slice(start.offset, end.offset).replace(/\r?\n$/, "");
    };

    visit(tree, (node, index, parent) => {
      if (node.type === "listItem" && node.checked !== null && node.checked !== undefined) {
        const box = /^(?:[-*+]|\d{1,9}[.)])[ \t]+(\[[ xX]\])/.exec(typed(node))?.[1] ?? (node.checked ? "[x]" : "[ ]");
        node.checked = null;
        const first = node.children[0];
        if (first?.type === "paragraph") first.children.unshift(textOf(`${box} `));
        else node.children.unshift({ type: "paragraph", children: [textOf(box)] });
        return undefined;
      }

      const unsafeLink = node.type === "link" && safeHref(node.url) === undefined;
      if (node.type === "link" && !unsafeLink) {
        node.url = safeHref(node.url) ?? "";
        return undefined;
      }
      if (!unsafeLink && !SHOWN_AS_TYPED.has(node.type)) return undefined;
      if (parent === undefined || index === undefined) return undefined;

      const text = textOf(typed(node));
      const inline = unsafeLink || PHRASING.has(node.type) || (node.type === "html" && INLINE_PARENTS.has(parent.type));
      parent.children[index] = inline ? text : { type: "paragraph", children: [text] };
      return SKIP;
    });
  };
}

// Defined once, so a streamed answer re-rendering does not rebuild them.
const REMARK_PLUGINS = [remarkGfm, remarkShowAsTyped, remarkBreaks];
const ALLOWED_ELEMENTS = [...MARKDOWN_ELEMENTS];
const COMPONENTS = {
  a: ({ node: _node, ...props }: ComponentProps<"a"> & { node?: object }) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
};

// Chakra's reset removes markers, quote borders and monospace: put back what makes each kind recognisable.
const STYLES = {
  overflowWrap: "anywhere",
  "& > * + *": { marginTop: "2" },
  "& p": { whiteSpace: "pre-wrap" },
  "& ul, & ol": { paddingInlineStart: "6" },
  "& ul": { listStyleType: "disc" },
  "& ol": { listStyleType: "decimal" },
  "& li > ul, & li > ol": { marginTop: "1" },
  "& blockquote": { borderInlineStartWidth: "3px", borderInlineStartColor: "border", paddingInlineStart: "3", color: "fg.muted" },
  "& a": { color: "fg.info", textDecoration: "underline" },
  "& del": { textDecoration: "line-through" },
  "& strong": { fontWeight: "bold" },
  "& em": { fontStyle: "italic" },
  "& code": { fontFamily: "mono", fontSize: "0.9em", bg: "bg.muted", paddingX: "1", rounded: "sm" },
  "& pre": { bg: "bg.muted", padding: "3", rounded: "md", overflowX: "auto", maxWidth: "100%" },
  "& pre code": { padding: "0", bg: "transparent", overflowWrap: "normal", whiteSpace: "pre" },
} as const;

/** A message's body, shown as the limited Markdown set in `@maple/schema`. The text is untrusted. */
export default memo(function MessageText({ body }: { body: string }) {
  return (
    <Box css={STYLES} minWidth="0">
      <Markdown remarkPlugins={REMARK_PLUGINS} allowedElements={ALLOWED_ELEMENTS} components={COMPONENTS}>
        {body}
      </Markdown>
    </Box>
  );
});
