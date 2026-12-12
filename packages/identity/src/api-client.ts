import { ApiErrorBodySchema, type ApiErrorCode } from "@maple/schema";
import { z } from "zod";
import type { ProviderKind } from "./cognito-provider.js";
import { SessionChangedError } from "./provider.js";

/** The API refused the request. The message is written for people. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(options: { status: number; code: ApiErrorCode; message: string; details?: unknown }) {
    super(options.message);
    this.name = "ApiRequestError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
  }
}

/**
 * The API did not answer: a network failure, or a response that is not what our API sends. `cause` is set only for a
 * failure before the response was read, so it never holds anything from one.
 */
export class ApiUnreachableError extends Error {
  constructor(options?: ErrorOptions) {
    super("Maple can't reach its server.", options);
    this.name = "ApiUnreachableError";
  }
}

/** Longer than API Gateway's limit of 30 seconds, so its own answer arrives first. */
const TIMEOUT_MS = 35_000;

export type ApiClient = {
  /**
   * Throws `ApiRequestError` when the API refuses, `ApiUnreachableError` when it can't be reached or takes too long, and
   * `SessionChangedError`, with nothing sent, when the stored sign-in is no longer this session's.
   */
  request<T>(method: string, path: string, options: { schema: { parse(data: unknown): T }; body?: unknown }): Promise<T>;
};

/**
 * A client for one signed-in session: create a new one for each. The session ends once, however many requests fail
 * together: `onUnauthenticated` on a 401, or `onSessionChanged` when `authHeaders` throws `SessionChangedError`,
 * whichever comes first.
 */
export function createApiClient(options: {
  /** The API's origin, or "" for the page's own. */
  baseUrl: string;
  authHeaders(): Promise<Record<string, string>>;
  onUnauthenticated?: () => void;
  onSessionChanged?: () => void;
  fetch?: typeof fetch;
}): ApiClient {
  const send = options.fetch ?? globalThis.fetch;
  let ended = false;
  const end = (report?: () => void) => {
    if (ended) return;
    ended = true;
    report?.();
  };

  return {
    async request(method, path, { schema, body }) {
      const controller = new AbortController();
      const exchange = async () => {
        const headers = await options.authHeaders();
        controller.signal.throwIfAborted(); // the caller has been told it failed, so it must not be sent now
        const response = await send(`${options.baseUrl}${path}`, {
          method,
          signal: controller.signal,
          ...(body === undefined
            ? { headers }
            : { headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }),
        });
        return { response, text: await response.text() };
      };

      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const reason = new Error(`No answer in ${TIMEOUT_MS / 1000} seconds`);
          controller.abort(reason);
          reject(reason);
        }, TIMEOUT_MS);
      });
      let response: Response;
      let text: string;
      try {
        // A race, because aborting doesn't stop a wait for the auth headers.
        ({ response, text } = await Promise.race([exchange(), timeout]));
      } catch (cause) {
        if (cause instanceof SessionChangedError) {
          end(options.onSessionChanged);
          throw cause;
        }
        throw new ApiUnreachableError({ cause });
      } finally {
        clearTimeout(timer);
      }

      if (response.ok) {
        try {
          return schema.parse(JSON.parse(text));
        } catch (error) {
          // Not the error itself, here or as the cause: it can quote the response, which can hold a password.
          console.error("Unexpected response from the API", method, path, describeMismatch(error));
          throw new ApiUnreachableError();
        }
      }

      const refusal = parseErrorBody(text);
      if (response.status === 401) {
        end(options.onUnauthenticated);
        // API Gateway refuses a bad token itself, with a body of its own shape.
        throw new ApiRequestError({ status: 401, ...(refusal ?? { code: "UNAUTHENTICATED", message: "Sign in to continue." }) });
      }
      if (!refusal) throw new ApiUnreachableError();
      throw new ApiRequestError({ status: response.status, ...refusal });
    },
  };
}

/** Where a response differs from its schema: each issue's path and code, never its message or a value. */
function describeMismatch(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.map((issue) => `${issue.path.map(String).join(".")}: ${issue.code}`).join(", ");
  return error instanceof SyntaxError ? "not JSON" : "unreadable";
}

function parseErrorBody(text: string) {
  try {
    return ApiErrorBodySchema.parse(JSON.parse(text)).error;
  } catch {
    return null;
  }
}

/**
 * The API's origin from VITE_API_URL. Unset means the page's own origin, where the dev server proxies `/v1`, which
 * only the dev picker can use: real sign-in must name its API, in any build, or the local API answers 401 to every call.
 */
export function resolveApiUrl(url: string | undefined, options: { kind: ProviderKind }): string {
  if (!url && options.kind === "cognito") {
    throw new Error("VITE_API_URL is not set. Real sign-in needs it: set it in apps/web/.env to the ApiUrl output of the MapleApi stack.");
  }
  return (url ?? "").replace(/\/$/, "");
}
