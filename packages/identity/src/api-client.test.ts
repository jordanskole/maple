import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiRequestError, ApiUnreachableError, createApiClient, resolveApiUrl } from "./api-client.js";
import { SessionChangedError } from "./provider.js";

const schema = z.object({ name: z.string() });

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const unauthenticated = () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } });

function setup(respond: () => Response | Promise<Response>, authHeaders = async (): Promise<Record<string, string>> => ({ authorization: "Bearer t" })) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => respond());
  const onUnauthenticated = vi.fn();
  const onSessionChanged = vi.fn();
  const client = createApiClient({ baseUrl: "https://api.example", authHeaders, onUnauthenticated, onSessionChanged, fetch });
  return { fetch, onUnauthenticated, onSessionChanged, client };
}

describe("createApiClient", () => {
  it("sends the auth headers and parses the response with the schema", async () => {
    const { client, fetch } = setup(() => json(200, { name: "Kid 1", extra: true }));
    expect(await client.request("GET", "/v1/me", { schema })).toEqual({ name: "Kid 1" });
    expect(fetch).toHaveBeenCalledWith("https://api.example/v1/me", { method: "GET", headers: { authorization: "Bearer t" } });
  });

  it("sends a body as JSON", async () => {
    const { client, fetch } = setup(() => json(200, { name: "Kid 1" }));
    await client.request("PATCH", "/v1/members/1", { schema, body: { displayName: "Kid 1" } });
    expect(fetch).toHaveBeenCalledWith("https://api.example/v1/members/1", {
      method: "PATCH",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: '{"displayName":"Kid 1"}',
    });
  });

  it("throws ApiRequestError with the server's code and message", async () => {
    const { client, onUnauthenticated } = setup(() =>
      json(409, { error: { code: "CONFLICT", message: "That username is taken.", details: { field: "username" } } }),
    );
    const error = await client.request("POST", "/v1/members", { schema, body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 409, code: "CONFLICT", message: "That username is taken.", details: { field: "username" } });
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it("calls onUnauthenticated once on a 401", async () => {
    const { client, onUnauthenticated } = setup(unauthenticated);
    await expect(client.request("GET", "/v1/me", { schema })).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("calls onUnauthenticated once when several requests fail together", async () => {
    const { client, onUnauthenticated } = setup(unauthenticated);
    const results = await Promise.allSettled([1, 2, 3].map(() => client.request("GET", "/v1/me", { schema })));
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("treats the gateway's own 401, which has another shape, as a 401", async () => {
    const { client, onUnauthenticated } = setup(() => json(401, { message: "Unauthorized" }));
    const error = await client.request("GET", "/v1/me", { schema }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("throws ApiUnreachableError on a network failure and on a 500 that isn't our shape", async () => {
    const offline = setup(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(offline.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
    // What the Vite proxy answers when the API is not running.
    const proxy = setup(() => new Response("", { status: 500 }));
    await expect(proxy.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
    expect(proxy.onUnauthenticated).not.toHaveBeenCalled();
  });

  it("throws ApiUnreachableError when a success is not what the schema expects", async () => {
    const page = setup(() => new Response("<!doctype html>", { status: 200 }));
    await expect(page.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
    const other = setup(() => json(200, { unexpected: true }));
    await expect(other.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
  });

  it("throws ApiUnreachableError, without sending anything, when the token can't be refreshed", async () => {
    const { client, fetch } = setup(
      () => json(200, {}),
      () => Promise.reject(new TypeError("Failed to fetch")),
    );
    await expect(client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("createApiClient when the stored sign-in is no longer the session's", () => {
  it("sends nothing, fails with SessionChangedError, and reports it once for requests that fail together", async () => {
    const { client, fetch, onSessionChanged, onUnauthenticated } = setup(
      () => json(200, { name: "Kid 1" }),
      () => Promise.reject(new SessionChangedError()),
    );
    const results = await Promise.allSettled([1, 2, 3].map(() => client.request("GET", "/v1/me", { schema })));
    for (const result of results) expect(result).toMatchObject({ status: "rejected", reason: expect.any(SessionChangedError) });
    expect(fetch).not.toHaveBeenCalled();
    expect(onSessionChanged).toHaveBeenCalledTimes(1);
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });
});

describe("resolveApiUrl", () => {
  it("uses the page's own origin when unset with the dev picker", () => {
    expect(resolveApiUrl(undefined, { kind: "dev" })).toBe("");
    expect(resolveApiUrl("", { kind: "dev" })).toBe("");
  });

  it("drops a trailing slash", () => {
    expect(resolveApiUrl("https://api.example/", { kind: "cognito" })).toBe("https://api.example");
  });

  it("refuses real sign-in with no API, in any build, and says where to find the URL", () => {
    for (const url of ["", undefined]) {
      expect(() => resolveApiUrl(url, { kind: "cognito" })).toThrow(/VITE_API_URL.*ApiUrl.*MapleApi/);
    }
  });
});
