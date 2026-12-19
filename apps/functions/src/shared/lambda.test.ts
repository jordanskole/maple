import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { cognitoTokenVerifier } from "@maple/identity/aws";
import { Hono } from "hono";
import { inspect } from "node:util";
import { afterEach, expect, it, vi } from "vitest";
import { createApi } from "./api.js";
import type { AppEnv } from "./caller.js";
import { identityFrom, lambdaHandler } from "./lambda.js";
import { TEST_POOL, webToken } from "./test-tokens.js";

const event = {
  version: "2.0",
  rawPath: "/",
  rawQueryString: "",
  headers: {},
  requestContext: { domainName: "api.example", http: { method: "GET", path: "/" } },
  body: null,
  isBase64Encoded: false,
} as unknown as LambdaEvent;

afterEach(() => vi.restoreAllMocks());

it("tries again after a failed start, then keeps the app it started", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const start = vi.fn(async () => new Hono<AppEnv>().get("/", (c) => c.text("hello")));
  start.mockRejectedValueOnce(new Error("secret detail"));
  const handler = lambdaHandler(start);
  const send = () => handler(event, {} as LambdaContext);

  const failed = await send();
  expect(failed.statusCode).toBe(500);
  expect(failed.body).not.toContain("secret detail");
  expect(await send()).toMatchObject({ statusCode: 200, body: "hello" });
  expect(await send()).toMatchObject({ statusCode: 200, body: "hello" });
  expect(start).toHaveBeenCalledTimes(2);
});

it("answers a logged 500, not a 401, when Cognito's keys can't be read", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const verify = cognitoTokenVerifier({ ...TEST_POOL, fetchKeys: () => Promise.reject(new Error("no network")) });
  const app = createApi([], { prisma: {} as never, identityOf: identityFrom(verify) });
  const authorization = webToken("01890a5d-ac96-774b-bcce-b302099a8057");

  expect((await app.request("/v1/me", { headers: { authorization } })).status).toBe(500);
  expect(log).toHaveBeenCalledTimes(1);
  expect(inspect(log.mock.calls, { depth: null })).not.toContain(authorization.split(".")[1]);

  expect((await app.request("/v1/me", { headers: { authorization: "Bearer nonsense" } })).status).toBe(401);
  expect(log).toHaveBeenCalledTimes(1);
});
