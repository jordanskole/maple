import { ApiRequestError, ApiUnreachableError, SessionChangedError } from "@maple/identity";
import { describe, expect, it } from "vitest";
import { mayHaveWorked, readError } from "./readError";

const invalid = (...paths: string[]) =>
  new ApiRequestError({
    status: 400,
    code: "VALIDATION_ERROR",
    message: "The request is not valid.",
    details: paths.map((path) => ({ path, message: `Fix ${path}` })),
  });

describe("readError", () => {
  it("says nothing when the session is over: the screen is being replaced", () => {
    const expired = new ApiRequestError({ status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." });
    for (const error of [null, expired, new SessionChangedError()]) expect(readError(error)).toEqual({ message: null, fields: {} });
  });

  it("gives the server's message, and a plain one for anything unexpected", () => {
    expect(readError(new ApiRequestError({ status: 409, code: "CONFLICT", message: "Taken." })).message).toBe("Taken.");
    expect(readError(new ApiUnreachableError()).message).toBe("Maple can't reach its server.");
    expect(readError(new TypeError("x is undefined")).message).toBe("Something went wrong.");
  });

  it("puts errors on the form's own fields, and keeps the general message for any other", () => {
    expect(readError(invalid("username", "roleIds.0"), ["username", "roleIds"])).toEqual({
      message: null,
      fields: { username: "Fix username", roleIds: "Fix roleIds.0" },
    });
    expect(readError(invalid("username", "elsewhere"), ["username"])).toEqual({
      message: "The request is not valid.",
      fields: { username: "Fix username" },
    });
  });
});

describe("mayHaveWorked", () => {
  const answer = (status: number) => new ApiRequestError({ status, code: "INTERNAL_ERROR", message: "No." });

  it("is true when there was no usable answer, or the server failed", () => {
    for (const error of [new ApiUnreachableError(), answer(500), answer(503)]) expect(mayHaveWorked(error)).toBe(true);
  });

  it("is false for a refusal, an ended session and no error", () => {
    for (const error of [null, new SessionChangedError(), answer(400), answer(401), answer(409)]) expect(mayHaveWorked(error)).toBe(false);
  });
});
