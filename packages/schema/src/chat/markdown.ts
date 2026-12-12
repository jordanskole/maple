/** The Markdown elements a message may show. Anything else appears as the plain text that was typed. */
export const MARKDOWN_ELEMENTS = ["p", "br", "strong", "em", "del", "code", "pre", "a", "ul", "ol", "li", "blockquote"] as const;
export type MarkdownElement = (typeof MARKDOWN_ELEMENTS)[number];

/** A link opens only an address with one of these protocols. */
export const LINK_PROTOCOLS = ["http:", "https:", "mailto:"] as const;

/** What the runner tells an agent about how to write a message. */
export const MARKDOWN_FOR_AGENTS =
  "Messages are shown as Markdown with only bold, italic, strikethrough, inline code, code blocks, links (http, https or mailto), bulleted and numbered lists and quotes; raw HTML, images, headings and tables are not supported and appear as plain text.";
