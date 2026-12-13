import path from "node:path";
import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { build } from "esbuild";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const event = {
  version: "2.0",
  rawPath: "/v1/chat/sync",
  rawQueryString: "",
  headers: {},
  requestContext: { domainName: "api.example", http: { method: "POST", path: "/v1/chat/sync" } },
  body: null,
  isBase64Encoded: false,
} as unknown as LambdaEvent;

beforeEach(() => {
  vi.resetModules(); // a new container: nothing built yet
  vi.stubEnv("DATASETS_BUCKET", "bucket");
  // Never connected to: these requests are refused before any query.
  vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
  vi.stubEnv("DATABASE_URL_PARAMETER", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("starts, serves the chat routes, and asks who is calling", async () => {
  const { handler } = await import("./lambda.js");
  expect((await handler(event, {} as LambdaContext)).statusCode).toBe(401);
});

it("has no dev sign-in in its bundle", async () => {
  const result = await build({
    entryPoints: [path.join(import.meta.dirname, "lambda.ts")],
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    target: "node24",
    mainFields: ["module", "main"],
    // A native library, left out of the real bundle too (`duckDbBundling` in `@maple/infra`).
    external: ["@duckdb/*"],
    logLevel: "error",
  });
  const output = result.outputFiles[0]!.text;
  expect(output).toContain("maple:memberId"); // it is the real app, not an empty file
  expect(output).toContain("@duckdb/node-api");
  expect(output).not.toContain("x-maple-dev-member");
  expect(Object.keys(result.metafile.inputs).filter((file) => /team\/(local|loopback)\.ts$/.test(file))).toEqual([]);
});
