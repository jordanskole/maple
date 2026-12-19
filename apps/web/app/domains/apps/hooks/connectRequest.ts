/** What an app asked for in the address of the Allow page. Nothing in it is trusted until the API has accepted the first two. */
export type ConnectRequest = {
  clientId: string;
  redirectUri: string;
  /** Empty when it wasn't sent. */
  responseType: string;
  state: string | null;
  codeChallenge: string | null;
  codeChallengeMethod: string | null;
};

/** The one Cognito scope an app's token has. What the app may do comes from its registration, so its own `scope` is ignored. */
const SCOPE = "maple/api";

/**
 * Reads the raw query string. Null when client_id or redirect_uri is missing or repeated.
 *
 * Give it `window.location.search`, never the router's parsed search: that turns `1e3` into 1000, and an app refuses an
 * answer whose `state` isn't exactly what it sent.
 */
export function readConnectRequest(search: string): ConnectRequest | null {
  const params = new URLSearchParams(search);
  const [clientId, ...otherClients] = params.getAll("client_id");
  const [redirectUri, ...otherAddresses] = params.getAll("redirect_uri");
  if (!clientId || !redirectUri || otherClients.length > 0 || otherAddresses.length > 0) return null;
  return {
    clientId,
    redirectUri,
    responseType: params.get("response_type") ?? "",
    state: params.get("state"),
    codeChallenge: params.get("code_challenge"),
    codeChallengeMethod: params.get("code_challenge_method"),
  };
}

/** Cognito's authorize URL for this request, with scope=maple/api. */
export function authorizeUrl(cognitoDomain: string, request: ConnectRequest): string {
  const url = new URL("/oauth2/authorize", cognitoDomain);
  url.search = query({
    response_type: request.responseType,
    client_id: request.clientId,
    redirect_uri: request.redirectUri,
    scope: SCOPE,
    state: request.state,
    code_challenge: request.codeChallenge,
    code_challenge_method: request.codeChallengeMethod,
  });
  return url.href;
}

/** Back to the app with an error. Keeps the redirect URL's own query. */
export function errorUrl(request: ConnectRequest, error: "access_denied" | "unsupported_response_type"): string {
  const { redirectUri, state } = request;
  // Added as text, because `searchParams` would rewrite the app's own query. A registered address has no `#`.
  const joint = !redirectUri.includes("?") ? "?" : /[?&]$/.test(redirectUri) ? "" : "&";
  return `${redirectUri}${joint}${query({ error, state })}`;
}

/** A query string of the values that are there. */
function query(values: Record<string, string | null>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== null) params.set(name, value);
  return params.toString();
}
