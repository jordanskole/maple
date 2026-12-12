import path from "node:path";
import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { ApiErrorBodySchema } from "@maple/schema";
import { build } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memberIdFromClaims } from "../shared/lambda.js";

const MEMBER_ID = "01890a5d-ac96-774b-bcce-b302099a8057";

/** What API Gateway sends for `GET /v1/me` (payload format 2.0). `authorizer` is what its JWT authorizer verified. */
function gatewayEvent(options: { authorizer?: unknown; headers?: Record<string, string>; body?: string } = {}) {
  return {
    version: "2.0",
    routeKey: "GET /v1/{proxy+}",
    rawPath: "/v1/me",
    rawQueryString: "",
    headers: { host: "api.example", ...options.headers },
    requestContext: {
      domainName: "api.example",
      http: { method: "GET", path: "/v1/me", protocol: "HTTP/1.1", sourceIp: "192.0.2.1", userAgent: "test" },
      ...(options.authorizer === undefined ? {} : { authorizer: options.authorizer }),
    },
    body: options.body ?? null,
    isBase64Encoded: false,
  };
}

describe("memberIdFromClaims", () => {
  it("reads maple:memberId from requestContext.authorizer.jwt.claims", () => {
    const event = gatewayEvent({ authorizer: { jwt: { claims: { sub: "abc", "maple:memberId": MEMBER_ID }, scopes: null } } });
    expect(memberIdFromClaims(event)).toBe(MEMBER_ID);
  });

  it("returns null for an access token's claims, or no authorizer", () => {
    const accessToken = { jwt: { claims: { sub: "abc", token_use: "access", client_id: "web" }, scopes: null } };
    expect(memberIdFromClaims(gatewayEvent({ authorizer: accessToken }))).toBeNull();
    expect(memberIdFromClaims(gatewayEvent())).toBeNull();
    expect(memberIdFromClaims(undefined)).toBeNull();
  });

  it("ignores a member id anywhere but the verified claims", () => {
    const event = gatewayEvent({
      headers: { "maple:memberId": MEMBER_ID, "x-maple-dev-member": MEMBER_ID },
      body: JSON.stringify({ "maple:memberId": MEMBER_ID, requestContext: { authorizer: { jwt: { claims: { "maple:memberId": MEMBER_ID } } } } }),
    });
    expect(memberIdFromClaims(event)).toBeNull();
  });
});

describe("handler", () => {
  beforeEach(() => {
    vi.resetModules(); // a new container: nothing built yet
    vi.stubEnv("USER_POOL_ID", "us-east-2_example");
    vi.stubEnv("SCHEDULE_GROUP", "group");
    vi.stubEnv("STARTER_ARN", "arn:starter");
    vi.stubEnv("SCHEDULER_ROLE_ARN", "arn:role");
    // Never connected to: these requests are refused before any query.
    vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
    vi.stubEnv("DATABASE_URL_PARAMETER", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function container() {
    const { handler } = await import("./lambda.js");
    return async (event = gatewayEvent()) => {
      const result = await handler(event as unknown as LambdaEvent, {} as LambdaContext);
      return { status: result.statusCode, headers: result.headers, error: ApiErrorBodySchema.parse(JSON.parse(result.body)).error };
    };
  }

  it("answers 401 without a member id in the claims, whatever the headers say", async () => {
    const send = await container();
    const { status, error } = await send(gatewayEvent({ headers: { "x-maple-dev-member": MEMBER_ID } }));
    expect(status).toBe(401);
    expect(error.code).toBe("UNAUTHENTICATED");
  });

  it.each([
    ["USER_POOL_ID", {}],
    ["STARTER_ARN", {}],
    ["DATABASE_URL_PARAMETER", { DATABASE_URL: undefined }],
  ])("answers a logged 500 when %s is missing, and starts on the next request once it is there", async (missing, env) => {
    vi.stubEnv(missing, undefined);
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = await container();

    const failed = await send();
    expect(failed.status).toBe(500);
    expect(failed.headers).toMatchObject({ "content-type": "application/json" });
    expect(failed.error).toEqual({ code: "INTERNAL_ERROR", message: "Something went wrong." });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]!.at(-1))).toContain(`${missing} is not set`);

    vi.stubEnv("USER_POOL_ID", "us-east-2_example");
    vi.stubEnv("STARTER_ARN", "arn:starter");
    vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
    expect((await send()).status).toBe(401);
  });
});

describe("the Lambda bundle", () => {
  it("has no dev sign-in, and no DuckDB", async () => {
    const result = await build({
      entryPoints: [path.join(import.meta.dirname, "lambda.ts")],
      bundle: true,
      write: false,
      metafile: true,
      platform: "node",
      format: "esm",
      target: "node24",
      mainFields: ["module", "main"],
      logLevel: "error",
    });
    const output = result.outputFiles[0]!.text;
    expect(output).toContain("maple:memberId"); // it is the real app, not an empty file
    expect(output).not.toContain("x-maple-dev-member");
    expect(Object.keys(result.metafile.inputs).filter((file) => /team\/(local|loopback)\.ts$/.test(file))).toEqual([]);
    // DuckDB is 100 MB: only the reactor and the runs Lambda carry it.
    expect(output).not.toContain("@duckdb");
  });
});
