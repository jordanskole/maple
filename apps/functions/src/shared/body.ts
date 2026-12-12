import type { FieldErrors } from "@maple/schema";
import type { Context } from "hono";
import type { z } from "zod";
import { ApiError } from "./errors.js";

/**
 * Read a request's JSON body and check it against `schema`. This is where bad input becomes a 400: a JSON syntax
 * error or a failed validation anywhere else is a server fault and stays a 500.
 * The error details name the fields, never the submitted values.
 */
export async function readBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new ApiError("VALIDATION_ERROR", "The request body is not valid JSON.");
    throw error;
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const details: FieldErrors = result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    throw new ApiError("VALIDATION_ERROR", "The request is not valid.", details);
  }
  return result.data;
}
