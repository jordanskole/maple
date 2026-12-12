import type { LambdaContext, LambdaEvent } from "@hono/aws-lambda";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import type { AppEnv } from "./caller.js";
import { lambdaHandler } from "./lambda.js";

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
