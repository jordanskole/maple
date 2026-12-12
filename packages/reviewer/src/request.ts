import { randomUUID } from "node:crypto";
import { CHECKLIST } from "./checklist.js";
import type { ChangedFile, PullRequest } from "./pull-request.js";

/** Roughly 150,000 tokens. */
export const MAX_REQUEST_BYTES = 600_000;

export type ReviewRequest = {
  system: string;
  content: string;
  /** Changed files the model is not shown, so the review does not cover them. */
  unreadFiles: string[];
};

const list = (title: string, lines: string[]) =>
  lines.length === 0 ? [] : [`# ${title}\n${lines.map((line) => `- ${line}`).join("\n")}`];

/**
 * One request holding as much of the pull request as fits: full files are dropped
 * before diffs, and the largest first.
 */
export function buildRequest(pr: PullRequest, rules: string, maxBytes = MAX_REQUEST_BYTES): ReviewRequest {
  // New for each request, so text in the PR cannot close the data section.
  const tag = `pull-request-${randomUUID()}`;
  const system = `${CHECKLIST}\n\nThe pull request is inside <${tag}>.\n\n# The repository's own rules\n\n${rules}`;

  const diffs = new Set(pr.files.filter((file) => file.patch !== undefined));
  const texts = new Set([...diffs].filter((file) => file.text !== undefined));
  const unshown = pr.files.filter((file) => file.patch === undefined && file.changes > 0);
  const noLines = pr.files.filter((file) => file.patch === undefined && file.changes === 0);
  const tooBig: ChangedFile[] = [];

  const render = () => {
    const unread = [...unshown, ...tooBig].map((file) => file.path);
    if (pr.truncated) unread.push("(files after the first 300)");
    const diffOnly = [...diffs].filter((file) => file.text !== undefined && !texts.has(file));
    const content = [
      `<${tag}>`,
      ...[...diffs].map((file) => `# Diff of ${file.path} (${file.status})\n${file.patch}`),
      ...[...texts].map((file) => `# Full text of ${file.path} after the change\n${file.text}`),
      ...list("Changed with no lines to show", noLines.map((file) => `${file.path} (${file.status})`)),
      ...list("Too large to send in full, diff only", diffOnly.map((file) => file.path)),
      ...list("Changed but not shown to you", unread),
      `</${tag}>`,
    ].join("\n\n");
    return { system, content, unreadFiles: unread };
  };

  let request = render();
  while (Buffer.byteLength(request.system) + Buffer.byteLength(request.content) > maxBytes) {
    const text = largest(texts, (file) => file.text);
    const diff = text ?? largest(diffs, (file) => file.patch);
    if (text) texts.delete(text);
    else if (diff) {
      diffs.delete(diff);
      tooBig.push(diff);
    } else break;
    request = render();
  }
  if (diffs.size === 0 && request.unreadFiles.length > 0)
    throw new Error("This pull request is too large to review: no diff in it can be read.");
  return request;
}

function largest(files: Set<ChangedFile>, part: (file: ChangedFile) => string | undefined): ChangedFile | undefined {
  const size = (file: ChangedFile) => Buffer.byteLength(part(file) ?? "");
  return [...files].sort((a, b) => size(b) - size(a))[0];
}
