import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** start-here.md, then the CLAUDE.md of each changed workspace, from the checkout at `root`. */
export async function readRules(root: string, paths: string[]): Promise<string> {
  const workspaces = new Set(paths.flatMap((file) => /^(?:apps|packages)\/[\w-]+(?=\/)/.exec(file) ?? []));
  const guides = [...workspaces].map((workspace) => `${workspace}/CLAUDE.md`);
  const found = [".claude/rules/start-here.md", ...guides.filter((guide) => existsSync(path.join(root, guide)))];
  const texts = await Promise.all(
    found.map(async (file) => `## ${file}\n\n${await readFile(path.join(root, file), "utf8")}`),
  );
  return texts.join("\n\n");
}
