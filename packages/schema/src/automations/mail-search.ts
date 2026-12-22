/**
 * Whether a Gmail search is safe to run inside a group of our own, `(<q>) after:…`: parentheses balance (never
 * closing before opening), every double-quoted phrase closes, and there are no curly braces.
 *
 * Brackets inside a double-quoted phrase are counted on their own: they must balance within the phrase, never
 * closing before opening. Gmail may read a quoted bracket as literal text or as a bracket, and a phrase whose own
 * brackets balance is safe either way: read as text it adds nothing, read as brackets it opens and closes inside
 * itself, so it can never close our outer group. `"(" a) OR (b ")"` and `"(a" b` are refused because the phrase's
 * brackets don't balance.
 */
export function isSafeSearch(q: string): boolean {
  let depth = 0;
  let quotedDepth = 0;
  let quoted = false;
  for (const char of q) {
    if (char === "{" || char === "}") return false;
    if (char === '"') {
      if (quoted && quotedDepth !== 0) return false;
      quoted = !quoted;
      continue;
    }
    if (char !== "(" && char !== ")") continue;
    const step = char === "(" ? 1 : -1;
    if (quoted) {
      quotedDepth += step;
      if (quotedDepth < 0) return false;
    } else {
      depth += step;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && !quoted;
}
