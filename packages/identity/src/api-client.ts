import { ApiErrorBodySchema, type ApiErrorCode } from "@maple/schema";
import type { ProviderKind } from "./cognito-provider.js";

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

/** The API did not answer: a network failure, or a response that is not from our API. */
export class ApiUnreachableError extends Error {
  constructor(options?: ErrorOptions) {
    super("Maple can't reach its server.", options);
    this.name = "ApiUnreachableError";
  }
}

export type ApiClient = {
  /** Throws `ApiRequestError` when the API refuses, `ApiUnreachableError` when it can't be reached. */
  request<T>(method: string, path: string, options: { schema: { parse(data: unknown): T }; body?: unknown }): Promise<T>;
};

/**
 * A client for one signed-in session: create a new one for each. `onUnauthenticated` runs at most once, on the first
 * 401, so requests that fail together end the session once, and a late 401 is reported to the session that sent it.
 */
export function createApiClient(options: {
  /** The API's origin, or "" for the page's own. */
  baseUrl: string;
  authHeaders(): Promise<Record<string, string>>;
  onUnauthenticated?: () => void;
  fetch?: typeof fetch;
}): ApiClient {
  const send = options.fetch ?? globalThis.fetch;
  let reportedUnauthenticated = false;

  return {
    async request(method, path, { schema, body }) {
      let response: Response;
      let text: string;
      try {
        const headers = await options.authHeaders();
        response = await send(`${options.baseUrl}${path}`, {
          method,
          ...(body === undefined
            ? { headers }
            : { headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }),
        });
        text = await response.text();
      } catch (cause) {
        throw new ApiUnreachableError({ cause });
      }

      if (response.ok) {
        try {
          return schema.parse(JSON.parse(text));
        } catch (cause) {
          throw new ApiUnreachableError({ cause });
        }
      }

      const refusal = parseErrorBody(text);
      if (response.status === 401) {
        if (!reportedUnauthenticated) {
          reportedUnauthenticated = true;
          options.onUnauthenticated?.();
        }
        // API Gateway refuses a bad token itself, with a body of its own shape.
        throw new ApiRequestError({ status: 401, ...(refusal ?? { code: "UNAUTHENTICATED", message: "Sign in to continue." }) });
      }
      if (!refusal) throw new ApiUnreachableError();
      throw new ApiRequestError({ status: response.status, ...refusal });
    },
  };
}

function parseErrorBody(text: string) {
  try {
    return ApiErrorBodySchema.parse(JSON.parse(text)).error;
  } catch {
    return null;
  }
}

/**
 * The API's origin from VITE_API_URL. Unset means the page's own origin, where the dev server proxies `/v1`.
 * A production build with real sign-in must name its API.
 */
export function resolveApiUrl(url: string | undefined, options: { kind: ProviderKind; production: boolean }): string {
  if (!url && options.production && options.kind === "cognito") throw new Error("VITE_API_URL is not set");
  return (url ?? "").replace(/\/$/, "");
}
