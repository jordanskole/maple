import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readRules } from "./rules.js";

describe("readRules", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "rules-test-"));
    const write = async (file: string, text: string) => {
      await mkdir(path.join(root, path.dirname(file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    };
    await write(".claude/rules/start-here.md", "START");
    await write("packages/schema/CLAUDE.md", "SCHEMA");
    await write("apps/web/CLAUDE.md", "WEB");
    await write("docs/CLAUDE.md", "DOCS");
  });
  afterEach(() => rm(root, { recursive: true }));

  it("reads the rules and each changed workspace's guide once", async () => {
    const rules = await readRules(root, ["packages/schema/src/a.ts", "packages/schema/src/b.ts", "apps/web/a.tsx"]);
    expect(rules.match(/START|SCHEMA|WEB|DOCS/g)).toEqual(["START", "SCHEMA", "WEB"]);
  });

  it("skips a workspace with no guide", async () => {
    expect((await readRules(root, ["packages/new/src/a.ts"])).match(/START|SCHEMA|WEB|DOCS/g)).toEqual(["START"]);
  });

  it("reads nothing outside apps and packages", async () => {
    const rules = await readRules(root, ["../x/a.ts", "packages/../a.ts", "docs/a.md"]);
    expect(rules.match(/START|SCHEMA|WEB|DOCS/g)).toEqual(["START"]);
  });
});
