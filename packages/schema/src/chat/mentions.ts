function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Blank out fenced code: a line of three or more backticks or tildes (up to three
 * spaces of indent), to the first line with a run of the same character at least as
 * long, or to the end of the text. A backtick fence's info string can't hold a backtick.
 */
function withoutFences(body: string): string {
  const out: string[] = [];
  let open: { char: string; length: number } | null = null;
  for (const line of body.split(/\r\n|\n|\r/)) {
    if (open) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === open.char && close[1]!.length >= open.length) open = null;
      out.push("");
      continue;
    }
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence && !(fence[1]![0] === "`" && fence[2]!.includes("`"))) {
      open = { char: fence[1]![0]!, length: fence[1]!.length };
      out.push("");
    } else out.push(line);
  }
  return out.join("\n");
}

/**
 * Blank out code spans in one paragraph: a backtick run closed by the next run of the
 * same length; line breaks may sit inside. A backslash-escaped or unmatched run is text.
 */
function withoutSpans(paragraph: string): string {
  const runs = [...paragraph.matchAll(/`+/g)];
  let text = "";
  let from = 0;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    if (run.index < from) continue;
    // An even number of backslashes escape each other, and leave the run alone.
    let backslashes = 0;
    while (paragraph[run.index - 1 - backslashes] === "\\") backslashes++;
    if (backslashes % 2 === 1) continue;
    const close = runs.slice(i + 1).find((r) => r[0].length === run[0].length);
    if (!close) continue;
    text += `${paragraph.slice(from, run.index)} `;
    from = close.index + close[0].length;
  }
  return text + paragraph.slice(from);
}

/**
 * Messages are CommonMark, so this follows its code rules: fences and spans. Not
 * handled: code indented by four spaces, and fences inside quotes or lists.
 */
function withoutCode(body: string): string {
  return withoutFences(body).split(/\n[ \t]*\n/).map(withoutSpans).join("\n\n");
}

/**
 * The handles mentioned in a message body, deduplicated, in the order of
 * `handles`. A mention is `@handle` not preceded by a word character, `@`, `.`
 * or `-`, and not followed by a word character or `-`; case is ignored. Code
 * spans and code blocks are skipped.
 */
export function findMentions(body: string, handles: readonly string[]): string[] {
  const text = withoutCode(body);
  return handles.filter((handle) =>
    new RegExp(`(?<![\\w@.-])@${escapeRegExp(handle)}(?![\\w-])`, "i").test(text),
  );
}
