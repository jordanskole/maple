import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export type GoogleClient = { clientId: string; clientSecret: string };

/** Google refused the refresh token (`invalid_grant`): the person must reconnect. */
export class GmailRefused extends Error {
  constructor() {
    super("Google refused the refresh token");
    this.name = "GmailRefused";
  }
}

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile";
const MESSAGES_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const TIMEOUT_MS = 10_000;

const TokenReply = z.object({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
});
const ErrorReply = z.object({ error: z.string().optional() });
const ProfileReply = z.object({ emailAddress: z.string() });
const ListReply = z.object({
  messages: z.array(z.object({ id: z.string() })).optional(),
  nextPageToken: z.string().optional(),
});

export function authorizationUrl(input: {
  client: GoogleClient;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: input.client.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

/** Reads a reply through a schema. Failures say only which call, never what was received. */
async function readReply<T>(
  call: string,
  response: Response,
  schema: z.ZodType<T>,
): Promise<T> {
  const parsed = schema.safeParse(
    await response.json().catch(() => {
      throw new Error(`Google ${call} returned unreadable JSON`);
    }),
  );
  if (!parsed.success)
    throw new Error(`Google ${call} returned an unexpected reply`);
  return parsed.data;
}

function failed(call: string, status: number): Error {
  return new Error(`Google ${call} failed with status ${status}`);
}

async function postForm(
  call: string,
  url: string,
  form: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<Response> {
  return fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw new Error(`Google ${call} could not be reached`);
  });
}

export async function exchangeCode(
  input: {
    client: GoogleClient;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ refreshToken: string; scopes: string[] }> {
  const response = await postForm(
    "code exchange",
    TOKEN_URL,
    {
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier,
      client_id: input.client.clientId,
      client_secret: input.client.clientSecret,
    },
    fetchImpl,
  );
  if (!response.ok) throw failed("code exchange", response.status);
  const reply = await readReply("code exchange", response, TokenReply);
  if (!reply.refresh_token)
    throw new Error("Google code exchange returned no refresh token");
  return {
    refreshToken: reply.refresh_token,
    scopes: (reply.scope ?? "").split(" ").filter((s) => s !== ""),
  };
}

export async function accessToken(
  input: { client: GoogleClient; refreshToken: string },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await postForm(
    "token refresh",
    TOKEN_URL,
    {
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.client.clientId,
      client_secret: input.client.clientSecret,
    },
    fetchImpl,
  );
  if (!response.ok) {
    if (response.status === 400) {
      const reply = ErrorReply.safeParse(
        await response.json().catch(() => null),
      );
      if (reply.success && reply.data.error === "invalid_grant")
        throw new GmailRefused();
    }
    throw failed("token refresh", response.status);
  }
  const reply = await readReply("token refresh", response, TokenReply);
  if (!reply.access_token)
    throw new Error("Google token refresh returned no access token");
  return reply.access_token;
}

async function getJson(
  call: string,
  url: string,
  token: string,
  fetchImpl: typeof fetch,
) {
  const response = await fetchImpl(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw new Error(`Google ${call} could not be reached`);
  });
  if (!response.ok) throw failed(call, response.status);
  return response;
}

export async function profileAddress(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await getJson("profile", PROFILE_URL, token, fetchImpl);
  return (await readReply("profile", response, ProfileReply)).emailAddress;
}

/**
 * Revoke the grant behind a token. A token Google already holds invalid (`invalid_token`: revoked at Google, or
 * expired) counts as revoked, since there is nothing left to cut off; any other failure throws.
 */
export async function revoke(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await postForm("revoke", REVOKE_URL, { token }, fetchImpl);
  if (response.ok) return;
  if (response.status === 400) {
    const reply = ErrorReply.safeParse(await response.json().catch(() => null));
    if (reply.success && reply.data.error === "invalid_token") return;
  }
  throw failed("revoke", response.status);
}

export async function listMessageIds(
  token: string,
  input: { q: string; max: number },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ids: string[]; hasMore: boolean }> {
  const url = new URL(MESSAGES_URL);
  url.search = new URLSearchParams({
    q: input.q,
    maxResults: String(input.max),
    includeSpamTrash: "false",
  }).toString();
  const response = await getJson(
    "message list",
    url.toString(),
    token,
    fetchImpl,
  );
  const reply = await readReply("message list", response, ListReply);
  return {
    ids: (reply.messages ?? []).map((m) => m.id),
    hasMore: reply.nextPageToken !== undefined,
  };
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function randomState(): string {
  return randomBytes(32).toString("base64url");
}

export function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
