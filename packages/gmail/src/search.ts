/**
 * The search for new mail in a period: the person's search in parentheses, so an OR can't
 * escape the period, then the period in epoch seconds (a second of slack each side), and
 * no sent mail, drafts or chats. Callers validate `q` with `isSafeSearch` first.
 */
export function newMailQuery(
  q: string | undefined,
  from: Date,
  to: Date,
): string {
  const after = Math.floor(from.getTime() / 1000) - 1;
  const before = Math.ceil(to.getTime() / 1000) + 1;
  const search = q?.trim() ? `(${q.trim()}) ` : "";
  return `${search}after:${after} before:${before} -in:sent -in:drafts -in:chats`;
}
