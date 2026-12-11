function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The handles mentioned in a message body, deduplicated, in the order of
 * `handles`. A mention is `@handle` not preceded by a word character, `@`, `.`
 * or `-`, and not followed by a word character or `-`; case is ignored.
 */
export function findMentions(body: string, handles: readonly string[]): string[] {
  return handles.filter((handle) =>
    new RegExp(`(?<![\\w@.-])@${escapeRegExp(handle)}(?![\\w-])`, "i").test(body),
  );
}
