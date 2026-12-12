function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A mention inside code is only text. An unclosed fence is not code: it shows as typed. */
function withoutCode(body: string): string {
  return body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]+`/g, " ");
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
