import path from "node:path";
import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { build } from "esbuild";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const event = {
  version: "2.0",
  rawPath: "/v1/automations/0190a000-0000-7000-8000-000000000002/runs",
  rawQueryString: "",
  headers: {},
  requestContext: {
    domainName: "api.example",
    // Claims like these came from the gateway's authorizer, which is gone; they are never read.
    authorizer: { jwt: { claims: { "maple:memberId": "01890a5d-ac96-774b-bcce-b302099a8057" }, scopes: null } },
    http: { method: "GET", path: "/v1/automations/0190a000-0000-7000-8000-000000000002/runs" },
  },
  body: null,
  isBase64Encoded: false,
} as unknown as LambdaEvent;

beforeEach(() => {
  vi.resetModules(); // a new container: nothing built yet
  vi.stubEnv("DATASETS_BUCKET", "bucket");
  vi.stubEnv("USER_POOL_ID", "us-east-2_example");
  vi.stubEnv("WEB_CLIENT_ID", "web-client");
  // Never connected to: these requests are refused before any query.
  vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
  vi.stubEnv("DATABASE_URL_PARAMETER", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const statusOf = async () => {
  const { handler } = await import("./runs-lambda.js");
  return (await handler(event, {} as LambdaContext)).statusCode;
};

it("starts, serves the run log's route, and answers 401 without a token, whoever the gateway's claims name", async () => {
  expect(await statusOf()).toBe(401);
});

it.each(["DATASETS_BUCKET", "USER_POOL_ID", "WEB_CLIENT_ID"])("answers a logged 500 without %s", async (missing) => {
  vi.stubEnv(missing, undefined);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await statusOf()).toBe(500);
  expect(String(log.mock.calls[0]!.at(-1))).toContain(`${missing} is not set`);
});

it("has no dev sign-in in its bundle", async () => {
  const result = await build({
    entryPoints: [path.join(import.meta.dirname, "runs-lambda.ts")],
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
  expect(output).not.toContain("x-maple-dev");
  expect(Object.keys(result.metafile.inputs).filter((file) => /team\/(local|loopback)\.ts$/.test(file))).toEqual([]);
});
