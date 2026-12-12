import { ApiErrorBodySchema, FieldErrorsSchema } from "@maple/schema";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readBody } from "./body.js";
import { toErrorResponse } from "./errors.js";

// A small app whose one route reads a body, with the same error mapping as the real one.
const Schema = z.object({ user: z.object({ name: z.string().min(2) }) });
const app = new Hono();
app.onError((error, c) => {
  const { status, body } = toErrorResponse(error);
  return c.json(body, status);
});
app.post("/echo", async (c) => c.json(await readBody(c, Schema)));

const post = (body: string) => app.request("/echo", { method: "POST", body, headers: { "content-type": "application/json" } });

describe("readBody", () => {
  it("returns the validated body", async () => {
    const res = await post(JSON.stringify({ user: { name: "Ann" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: { name: "Ann" } });
  });

  it("maps invalid JSON to 400 VALIDATION_ERROR", async () => {
    const res = await post("{nope");
    expect(res.status).toBe(400);
    const { error } = ApiErrorBodySchema.parse(await res.json());
    expect(error).toMatchObject({ code: "VALIDATION_ERROR", message: "The request body is not valid JSON." });
  });

  it("maps a failed validation to 400 with path and message per issue, never the submitted values", async () => {
    const res = await post(JSON.stringify({ user: { name: "x-secret-value".slice(0, 1) }, extra: "leaky-marker" }));
    expect(res.status).toBe(400);
    const text = await res.text();
    const { error } = ApiErrorBodySchema.parse(JSON.parse(text));
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.message).toBe("The request is not valid.");
    expect(FieldErrorsSchema.parse(error.details)).toEqual([{ path: "user.name", message: expect.any(String) }]);
    expect(text).not.toContain("leaky-marker");
  });

  it("never echoes a submitted value, even one a schema message might quote", async () => {
    const Strict = z.object({ kind: z.literal("a") });
    const strictApp = new Hono();
    strictApp.onError((error, c) => {
      const { status, body } = toErrorResponse(error);
      return c.json(body, status);
    });
    strictApp.post("/", async (c) => c.json(await readBody(c, Strict)));
    const res = await strictApp.request("/", { method: "POST", body: JSON.stringify({ kind: "submitted-marker" }) });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("submitted-marker");
  });
});
