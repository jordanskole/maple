import { describe, expect, it } from "vitest";
import {
  GmailRefused,
  accessToken,
  authorizationUrl,
  exchangeCode,
  hashState,
  listMessageIds,
  pkcePair,
  profileAddress,
  randomState,
  revoke,
} from "./google.js";

const client = { clientId: "cid", clientSecret: "csecret" };

function fakeFetch(status: number, body: string) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = (async (
    url: string | URL | Request,
    init?: RequestInit,
  ) => {
    requests.push({ url: String(url), init });
    return new Response(body, { status });
  }) as typeof fetch;
  return { requests, fetchImpl };
}

describe("authorizationUrl", () => {
  it("asks for gmail.readonly only, offline, with consent and S256", () => {
    const url = new URL(
      authorizationUrl({
        client,
        redirectUri: "https://x/cb",
        state: "st",
        codeChallenge: "ch",
      }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/gmail.readonly",
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe("ch");
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("response_type")).toBe("code");
  });
});

describe("exchangeCode", () => {
  it("returns the refresh token and scopes, sending the verifier", async () => {
    const { requests, fetchImpl } = fakeFetch(
      200,
      JSON.stringify({ refresh_token: "r", scope: "a b", access_token: "x" }),
    );
    const out = await exchangeCode(
      { client, code: "c", redirectUri: "https://x/cb", codeVerifier: "v" },
      fetchImpl,
    );
    expect(out).toEqual({ refreshToken: "r", scopes: ["a", "b"] });
    const form = new URLSearchParams(String(requests[0]?.init?.body));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code_verifier")).toBe("v");
    expect(requests[0]?.url).toBe("https://oauth2.googleapis.com/token");
  });
  it("refuses a reply with no refresh token", async () => {
    const { fetchImpl } = fakeFetch(
      200,
      JSON.stringify({ scope: "a", access_token: "x" }),
    );
    await expect(
      exchangeCode(
        { client, code: "c", redirectUri: "u", codeVerifier: "v" },
        fetchImpl,
      ),
    ).rejects.toThrow();
  });
});

describe("accessToken", () => {
  it("returns the access token", async () => {
    const { requests, fetchImpl } = fakeFetch(
      200,
      JSON.stringify({ access_token: "at" }),
    );
    expect(await accessToken({ client, refreshToken: "r" }, fetchImpl)).toBe(
      "at",
    );
    expect(
      new URLSearchParams(String(requests[0]?.init?.body)).get("grant_type"),
    ).toBe("refresh_token");
  });
  it("throws GmailRefused on invalid_grant and a plain Error on 500", async () => {
    const refused = fakeFetch(400, JSON.stringify({ error: "invalid_grant" }));
    await expect(
      accessToken({ client, refreshToken: "r" }, refused.fetchImpl),
    ).rejects.toBeInstanceOf(GmailRefused);
    const broken = fakeFetch(500, "oops");
    const error = await accessToken(
      { client, refreshToken: "r" },
      broken.fetchImpl,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(GmailRefused);
  });
});

describe("errors", () => {
  const body = "secret-token-xyz";
  const calls = (fetchImpl: typeof fetch) => [
    accessToken({ client, refreshToken: "r" }, fetchImpl),
    exchangeCode(
      { client, code: "c", redirectUri: "u", codeVerifier: "v" },
      fetchImpl,
    ),
    profileAddress("t", fetchImpl),
    listMessageIds("t", { q: "a", max: 1 }, fetchImpl),
    revoke("t", fetchImpl),
  ];
  async function expectFixedMessages(
    status: number,
    replyBody: string,
    mention?: string,
  ) {
    const { fetchImpl } = fakeFetch(status, replyBody);
    for (const call of calls(fetchImpl)) {
      const error = await call.catch((e: unknown) => e);
      if (!(error instanceof Error)) continue;
      expect(error.message).not.toContain(body);
      expect(error.cause).toBeUndefined();
      if (mention) expect(error.message).toContain(mention);
    }
  }
  it("never contain the response body", async () => {
    await expectFixedMessages(500, body, "500");
  });
  it("never contain a non-JSON body that came with 200", async () => {
    await expectFixedMessages(200, `<html>${body}</html>`);
    const { fetchImpl } = fakeFetch(200, `<html>${body}</html>`);
    await expect(profileAddress("t", fetchImpl)).rejects.toThrow(
      "Google profile returned unreadable JSON",
    );
  });
  it("never contain a JSON body of the wrong shape", async () => {
    await expectFixedMessages(
      200,
      JSON.stringify({
        emailAddress: 5,
        messages: body,
        access_token: 1,
        refresh_token: 2,
        scope: body,
      }),
    );
    const { fetchImpl } = fakeFetch(
      200,
      JSON.stringify({ emailAddress: body.length }),
    );
    await expect(profileAddress("t", fetchImpl)).rejects.toThrow(
      "Google profile returned an unexpected reply",
    );
  });
});

describe("profileAddress", () => {
  it("reads emailAddress with a bearer token", async () => {
    const { requests, fetchImpl } = fakeFetch(
      200,
      JSON.stringify({ emailAddress: "a@b.c" }),
    );
    expect(await profileAddress("tok", fetchImpl)).toBe("a@b.c");
    expect(requests[0]?.url).toBe(
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    );
    expect(new Headers(requests[0]?.init?.headers).get("authorization")).toBe(
      "Bearer tok",
    );
  });
});

describe("listMessageIds", () => {
  it("reports hasMore when there is a next page", async () => {
    const { requests, fetchImpl } = fakeFetch(
      200,
      JSON.stringify({
        messages: [{ id: "1" }, { id: "2" }],
        nextPageToken: "n",
      }),
    );
    expect(
      await listMessageIds("t", { q: "from:a", max: 2 }, fetchImpl),
    ).toEqual({
      ids: ["1", "2"],
      hasMore: true,
    });
    const url = new URL(requests[0]?.url ?? "");
    expect(url.searchParams.get("maxResults")).toBe("2");
    expect(url.searchParams.get("includeSpamTrash")).toBe("false");
    expect(url.searchParams.get("q")).toBe("from:a");
  });
  it("handles no messages", async () => {
    const { fetchImpl } = fakeFetch(200, "{}");
    expect(await listMessageIds("t", { q: "a", max: 2 }, fetchImpl)).toEqual({
      ids: [],
      hasMore: false,
    });
  });
});

describe("revoke", () => {
  it("posts the token", async () => {
    const { requests, fetchImpl } = fakeFetch(200, "");
    await revoke("tok", fetchImpl);
    expect(requests[0]?.url).toBe("https://oauth2.googleapis.com/revoke");
    expect(
      new URLSearchParams(String(requests[0]?.init?.body)).get("token"),
    ).toBe("tok");
  });
  it("counts a token Google already holds invalid as revoked", async () => {
    const { fetchImpl } = fakeFetch(
      400,
      JSON.stringify({
        error: "invalid_token",
        error_description: "Token expired or revoked",
      }),
    );
    await expect(revoke("tok", fetchImpl)).resolves.toBeUndefined();
  });
  it("throws for any other refusal or failure", async () => {
    await expect(
      revoke(
        "tok",
        fakeFetch(400, JSON.stringify({ error: "invalid_request" })).fetchImpl,
      ),
    ).rejects.toThrow();
    await expect(
      revoke("tok", fakeFetch(400, "not json").fetchImpl),
    ).rejects.toThrow();
    await expect(revoke("tok", fakeFetch(503, "").fetchImpl)).rejects.toThrow();
  });
});

describe("pkce", () => {
  it("makes a verifier, an S256 challenge and a hashable state", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomState()).not.toBe(randomState());
    expect(hashState("a")).toMatch(/^[0-9a-f]{64}$/);
  });
});
