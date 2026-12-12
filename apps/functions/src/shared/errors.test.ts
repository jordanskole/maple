import { AccountError } from "@maple/identity/aws";
import { Prisma } from "@maple/prisma";
import { ApiErrorBodySchema } from "@maple/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, toErrorResponse } from "./errors.js";

describe("toErrorResponse", () => {
  afterEach(() => vi.restoreAllMocks());

  it("maps an ApiError to its status and shape", () => {
    const { status, body } = toErrorResponse(new ApiError("NOT_FOUND", "No such member."));
    expect(status).toBe(404);
    expect(ApiErrorBodySchema.parse(body).error).toMatchObject({ code: "NOT_FOUND", message: "No such member." });
  });

  it("maps ZodError to 400 VALIDATION_ERROR with path and message per issue", () => {
    const result = z.object({ user: z.object({ name: z.string().min(2) }) }).safeParse({ user: { name: "x" } });
    const { status, body } = toErrorResponse(result.error);
    expect(status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details).toEqual([{ path: "user.name", message: expect.any(String) }]);
  });

  it("maps invalid JSON to 400 VALIDATION_ERROR", () => {
    let error: unknown;
    try {
      JSON.parse("{nope");
    } catch (e) {
      error = e;
    }
    const { status, body } = toErrorResponse(error);
    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: "VALIDATION_ERROR", message: "The request body is not valid JSON." });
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
});
