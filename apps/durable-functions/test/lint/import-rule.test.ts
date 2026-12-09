import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

describe("durable SDK import rule", () => {
  it("rejects an import of the durable SDK outside the adapter", async () => {
    const eslint = new ESLint({ cwd: repoRoot, ignore: false });
    const [result] = await eslint.lintFiles([path.join(import.meta.dirname, "forbidden-import.fixture.ts")]);
    const ruleIds = result!.messages.map((message) => message.ruleId);
    expect(ruleIds).toContain("no-restricted-imports");
  });

  it("allows it inside the adapter", async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    const [result] = await eslint.lintFiles([
      path.resolve(import.meta.dirname, "../../src/adapters/aws-durable/run-context.ts"),
    ]);
    expect(result!.messages.filter((message) => message.ruleId === "no-restricted-imports")).toEqual([]);
  });
});
