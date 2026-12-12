import { z } from "zod";

export const API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "INTERNAL_ERROR",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** The `details` of a VALIDATION_ERROR for a request body: one entry per problem, `path` dotted as in `user.name`. */
export const FieldErrorsSchema = z.array(z.object({ path: z.string(), message: z.string() }));
export type FieldErrors = z.infer<typeof FieldErrorsSchema>;

/**
 * Every non-2xx API response has this body. `details` stays unknown, so a new kind never breaks an old client: read
 * it with the schema for the kind you expect, such as `FieldErrorsSchema`.
 */
export const ApiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
