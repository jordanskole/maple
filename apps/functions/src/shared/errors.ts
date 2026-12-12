import { ChatRefusal } from "@maple/chat/refusal";
import { AccountError } from "@maple/identity/aws";
import { Prisma } from "@maple/prisma";
import type { ApiErrorBody, ApiErrorCode } from "@maple/schema";

/**
 * A refusal with a code from the API's error shape. The message is shown to people, so keep secrets out of it.
 * For an INTERNAL_ERROR, pass the original error as `cause`: it is logged and never sent.
 */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
    options?: ErrorOptions,
  ) {
    super(message, options);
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
 * (with where it happened, never the request's body or headers) and answered as a plain 500. An ApiError that is a
 * server fault is logged the same way and keeps its message.
 */
export function toErrorResponse(error: unknown, where?: { method: string; path: string }): ErrorResponse {
  const log = (fault: unknown) => console.error("Unhandled error", where ? `${where.method} ${where.path}` : "", fault);
  if (error instanceof ApiError) {
    if (error.code === "INTERNAL_ERROR") log(error.cause ?? error);
    return respond(error.code, error.message, error.details);
  }
  if (error instanceof AccountError) {
    return respond(error.code === "no-account" ? "NOT_FOUND" : "CONFLICT", error.message);
  }
  if (error instanceof ChatRefusal) {
    return error.reason === "not-found"
      ? respond("NOT_FOUND", "There is no such room or message.")
      : respond("FORBIDDEN", "Join this room to post in it.");
  }
  // A unique constraint, such as two members racing for one name. Prisma's message names columns, so it is not echoed.
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return respond("CONFLICT", "That already exists.");
  }
  log(error);
  return respond("INTERNAL_ERROR", "Something went wrong.");
}
