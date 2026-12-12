import { AccountError } from "@maple/identity/aws";
import { Prisma } from "@maple/prisma";
import type { ApiErrorBody, ApiErrorCode } from "@maple/schema";
import { ZodError } from "zod";

/** A refusal with a code from the API's error shape. The message is shown to people, so keep secrets out of it. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL_ERROR: 500,
} as const satisfies Record<ApiErrorCode, number>;

export type ErrorResponse = { status: (typeof STATUS)[ApiErrorCode]; body: ApiErrorBody };

function respond(code: ApiErrorCode, message: string, details?: unknown): ErrorResponse {
  const error: ApiErrorBody["error"] = { code, message };
  if (details !== undefined) error.details = details;
  return { status: STATUS[code], body: { error } };
}

/**
 * The one place an error becomes a response. Known errors keep their message; anything else is logged
 * (with where it happened, never the request's body or headers) and answered as a plain 500.
 */
export function toErrorResponse(error: unknown, where?: { method: string; path: string }): ErrorResponse {
  if (error instanceof ApiError) return respond(error.code, error.message, error.details);
  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    return respond("VALIDATION_ERROR", "The request is not valid.", details);
  }
  // c.req.json() throws a SyntaxError when the body is not JSON.
  if (error instanceof SyntaxError) return respond("VALIDATION_ERROR", "The request body is not valid JSON.");
  if (error instanceof AccountError) {
    return respond(error.code === "no-account" ? "NOT_FOUND" : "CONFLICT", error.message);
  }
  // A unique constraint, such as two members racing for one name. Prisma's message names columns, so it is not echoed.
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return respond("CONFLICT", "That already exists.");
  }
  console.error("Unhandled error", where ? `${where.method} ${where.path}` : "", error);
  return respond("INTERNAL_ERROR", "Something went wrong.");
}
