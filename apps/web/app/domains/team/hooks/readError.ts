import { ApiRequestError, ApiUnreachableError, SessionChangedError } from "@maple/identity";
import { FieldErrorsSchema } from "@maple/schema";

export type ReadError = {
  /** What to show above the form or list, or null when there is nothing to say there. */
  message: string | null;
  /** Messages to show beside a field, by the field's name in the request. */
  fields: Partial<Record<string, string>>;
};

/** True when the session is over or now someone else's. `SessionProvider` is already replacing the screen. */
export function isSessionOver(error: unknown): boolean {
  return error instanceof SessionChangedError || (error instanceof ApiRequestError && error.status === 401);
}

/** True when a change may have been made even though it failed: no usable answer came back, or the server broke. */
export function mayHaveWorked(error: unknown): boolean {
  return error instanceof ApiUnreachableError || (error instanceof ApiRequestError && error.status >= 500);
}

/**
 * A failed request, in words for the screen. `formFields` are the fields the form shows: a problem with any other one
 * keeps the general message, so nothing is hidden.
 */
export function readError(error: unknown, formFields: readonly string[] = []): ReadError {
  if (!error || isSessionOver(error)) return { message: null, fields: {} };
  if (error instanceof ApiUnreachableError) return { message: error.message, fields: {} };
  if (!(error instanceof ApiRequestError)) return { message: "Something went wrong.", fields: {} };

  const details = error.code === "VALIDATION_ERROR" ? FieldErrorsSchema.safeParse(error.details) : null;
  const fields: ReadError["fields"] = {};
  let allShown = details?.success === true && details.data.length > 0;
  for (const { path, message } of details?.data ?? []) {
    const field = path.split(".")[0]!; // a problem with one role is reported as `roleIds.0`
    if (formFields.includes(field)) fields[field] ??= message;
    else allShown = false;
  }
  return { message: allShown ? null : error.message, fields };
}
