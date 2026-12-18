/** The Markdown elements a message may show. Anything else appears as the plain text that was typed. */
export const MARKDOWN_ELEMENTS = ["p", "br", "strong", "em", "del", "code", "pre", "a", "ul", "ol", "li", "blockquote"] as const;

/** A link opens only an address with one of these protocols. */
export const LINK_PROTOCOLS = ["http:", "https:", "mailto:"] as const;

/** What the runner tells an agent about how to write a message. */
export const MARKDOWN_FOR_AGENTS =
  "Messages are shown as Markdown with only bold, italic, strikethrough, inline code, code blocks, links (http, https or mailto), bulleted and numbered lists and quotes; raw HTML, images, headings and tables are not supported and appear as plain text.";

const MARKDOWN_SPECIAL = new Set("\\*_`[]()#+-=.!>|~<&");

/**
 * Backslash-escapes every character that could make Markdown of typed text, so it shows as typed. The colon of `://`
 * is escaped too: an address that starts with a protocol becomes a link before an escape inside it is read, and would
 * show its backslashes. A blank line among others is given a no-break space: it would end the list item or paragraph
 * the text is put in.
 */
export function escapeMarkdown(text: string): string {
  let out = "";
  let index = 0;
  for (const char of text) {
    out += MARKDOWN_SPECIAL.has(char) || (char === ":" && text.startsWith("//", index + 1)) ? `\\${char}` : char;
    index += char.length;
  }
  const parts = out.split(/(\r\n|\r|\n)/);
  if (parts.length === 1) return out;
  // Every other part is a line break.
  return parts.map((part, at) => (at % 2 === 0 && /^[ \t]*$/.test(part) ? "\u00a0" : part)).join("");
}

/**
 * Markdown without its backslash escapes, for a place that shows a message as one piece of plain text. Other Markdown
 * stays as typed. Like Markdown itself, it drops a backslash only before ASCII punctuation.
 */
export function unescapeMarkdown(markdown: string): string {
  return markdown.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}
