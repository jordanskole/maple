import { ChatRefusal } from "@maple/chat";
import { AccountError } from "@maple/identity/aws";
import { Prisma } from "@maple/prisma";
import { ApiErrorBodySchema } from "@maple/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError, toErrorResponse } from "./errors.js";

describe("toErrorResponse", () => {
  afterEach(() => vi.restoreAllMocks());

  it("maps an ApiError to its status and shape", () => {
    const { status, body } = toErrorResponse(new ApiError("NOT_FOUND", "No such member."));
    expect(status).toBe(404);
    expect(ApiErrorBodySchema.parse(body).error).toMatchObject({ code: "NOT_FOUND", message: "No such member." });
  });

  it("maps AccountError to 409 CONFLICT, and no-account to 404", () => {
    const taken = toErrorResponse(new AccountError("username-taken", "That username is already taken."));
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatchObject({ code: "CONFLICT", message: "That username is already taken." });
    expect(toErrorResponse(new AccountError("email-taken", "x")).status).toBe(409);
    expect(toErrorResponse(new AccountError("has-account", "x")).status).toBe(409);
    const none = toErrorResponse(new AccountError("no-account", "This person has no account."));
    expect(none.status).toBe(404);
    expect(none.body.error.code).toBe("NOT_FOUND");
  });

  it("maps Prisma P2002 to 409 CONFLICT", () => {
    const error = new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`name`)", {
      code: "P2002",
      clientVersion: "test",
    });
    const { status, body } = toErrorResponse(error);
    expect(status).toBe(409);
    expect(body.error.code).toBe("CONFLICT");
    expect(JSON.stringify(body)).not.toContain("name");
  });

  it("hides unknown errors", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { status, body } = toErrorResponse(new Error("secret detail"));
    expect(status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain("secret detail");
    expect(log).toHaveBeenCalled();
  });

  it("logs the cause of an INTERNAL_ERROR with where it happened, and answers only its message", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error("secret detail");
    const error = new ApiError("INTERNAL_ERROR", "Half of it worked.", undefined, { cause });
    const { status, body } = toErrorResponse(error, { method: "POST", path: "/v1/things" });
    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: "INTERNAL_ERROR", message: "Half of it worked." } });
    expect(log).toHaveBeenCalledExactlyOnceWith("Unhandled error", "POST /v1/things", cause);
  });

  it("answers a SyntaxError or ZodError from inside a handler as a logged 500, not the caller's mistake", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = new Hono();
    app.onError((error, c) => {
      const { status, body } = toErrorResponse(error, { method: c.req.method, path: c.req.path });
      return c.json(body, status);
    });
    app.get("/syntax", () => {
      JSON.parse("{internal-secret");
      return new Response();
    });
    app.get("/zod", () => {
      z.object({ a: z.string() }).parse({ a: 1, note: "internal-secret" });
      return new Response();
    });

    for (const path of ["/syntax", "/zod"]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe("INTERNAL_ERROR");
      expect(text).not.toContain("internal-secret");
    }
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("logs the method and path of an unknown error, and nothing from the request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = new Hono();
    app.onError((error, c) => {
      const { status, body } = toErrorResponse(error, { method: c.req.method, path: c.req.path });
      return c.json(body, status);
    });
    app.post("/v1/boom", () => {
      throw new Error("kaboom");
    });

    await app.request("/v1/boom?token=query-marker", {
      method: "POST",
      headers: { authorization: "Bearer header-marker" },
      body: "body-marker",
    });

    const logged = log.mock.calls.flat().map((part) => (part instanceof Error ? part.message : String(part))).join(" ");
    expect(logged).toContain("POST /v1/boom");
    for (const marker of ["query-marker", "header-marker", "body-marker"]) expect(logged).not.toContain(marker);
  });

  it("maps what @maple/chat refuses, though errors.ts imports it by the subpath without DuckDB", () => {
    expect(toErrorResponse(new ChatRefusal("not-found"))).toEqual({
      status: 404,
      body: { error: { code: "NOT_FOUND", message: "There is no such room or message." } },
    });
    expect(toErrorResponse(new ChatRefusal("not-joined"))).toEqual({
      status: 403,
      body: { error: { code: "FORBIDDEN", message: "Join this room to post in it." } },
    });
  });
});
