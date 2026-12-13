import { Box } from "@chakra-ui/react";
import { MARKDOWN_ELEMENTS } from "@maple/schema";
import { memo, type ComponentProps } from "react";
import Markdown, { type ExtraProps } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import showUnsupportedAsTyped from "./showUnsupportedAsTyped";
import TextBoundary from "./TextBoundary";

// Defined once, so a streamed answer re-rendering does not rebuild them.
const REMARK_PLUGINS = [remarkGfm, remarkBreaks, showUnsupportedAsTyped];
const ALLOWED_ELEMENTS = [...MARKDOWN_ELEMENTS];
const COMPONENTS = {
  a: ({ node: _node, ...props }: ComponentProps<"a"> & ExtraProps) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
};

// Chakra's reset removes markers, quote borders and monospace: put back what makes each kind recognisable.
const STYLES = {
  overflowWrap: "anywhere",
  "& > * + *": { marginTop: "2" },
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
      {/* Very deep nesting overflows the parser's stack: show the text as it is typed rather than break the screen. */}
      <TextBoundary resetKey={body} fallback={<Box whiteSpace="pre-wrap">{body}</Box>}>
        <Markdown remarkPlugins={REMARK_PLUGINS} allowedElements={ALLOWED_ELEMENTS} components={COMPONENTS}>
          {body}
        </Markdown>
      </TextBoundary>
    </Box>
  );
});
