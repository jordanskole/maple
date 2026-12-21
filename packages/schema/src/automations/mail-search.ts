/**
 * Whether a Gmail search is safe to run: parentheses balance (never closing before
 * opening), double quotes come in pairs, and there are no curly braces.
 */
export function isSafeSearch(q: string): boolean {
  let depth = 0;
  let quotes = 0;
  for (const char of q) {
    if (char === "{" || char === "}") return false;
    if (char === '"') quotes += 1;
    if (char === "(") depth += 1;
    if (char === ")") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quotes % 2 === 0;
}
