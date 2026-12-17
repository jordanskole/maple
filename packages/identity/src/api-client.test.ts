import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => void vi.restoreAllMocks());

  it("sends the auth headers and parses the response with the schema", async () => {
    const { client, fetch } = setup(() => json(200, { name: "Kid 1", extra: true }));
    expect(await client.request("GET", "/v1/me", { schema })).toEqual({ name: "Kid 1" });
    expect(fetch).toHaveBeenCalledWith("https://api.example/v1/me", {
      method: "GET",
      headers: { authorization: "Bearer t" },
      signal: expect.any(AbortSignal),
    });
  });

  it("sends a body as JSON", async () => {
    const { client, fetch } = setup(() => json(200, { name: "Kid 1" }));
    await client.request("PATCH", "/v1/members/1", { schema, body: { displayName: "Kid 1" } });
    expect(fetch).toHaveBeenCalledWith("https://api.example/v1/members/1", {
      method: "PATCH",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: '{"displayName":"Kid 1"}',
      signal: expect.any(AbortSignal),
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

  it("names its refusals ApiRequestError, the string @maple/team, @maple/calendar and @maple/automations match on to not retry them", () => {
    // packages/team/src/queries.ts imports only types from here, so nothing else ties the two together.
    expect(new ApiRequestError({ status: 403, code: "FORBIDDEN", message: "No" }).name).toBe("ApiRequestError");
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
    vi.spyOn(console, "error").mockImplementation(() => {});
    const page = setup(() => new Response("<!doctype html>", { status: 200 }));
    await expect(page.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
    const other = setup(() => json(200, { unexpected: true }));
    await expect(other.client.request("GET", "/v1/me", { schema })).rejects.toBeInstanceOf(ApiUnreachableError);
  });

  it("logs a wrong shape once, with the issues' paths and codes and no value from the response", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const credentials = z.object({
      member: z.object({ roles: z.array(z.object({ name: z.string() })) }),
      // A message that quotes the value, as a careless schema could.
      password: z.string().refine(() => false, { error: (issue) => `bad: ${String(issue.input)}` }),
    });
    const { client } = setup(() => json(200, { member: { roles: [{ name: 7 }] }, password: "secret-marker" }));
    const error = await client.request("POST", "/v1/members", { schema: credentials, body: { displayName: "body-marker" } }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiUnreachableError);
    expect(log).toHaveBeenCalledTimes(1);
    const logged = inspect(log.mock.calls, { depth: 10, showHidden: true });
    for (const part of ["POST", "/v1/members", "member.roles.0.name", "invalid_type", "password", "custom"]) expect(logged).toContain(part);
    for (const text of [logged, inspect(error, { depth: 10, showHidden: true })]) {
      expect(text).not.toContain("secret-marker");
      expect(text).not.toContain("body-marker");
    }
  });

  it("logs a success that is not JSON, without quoting it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = setup(() => new Response("secret-marker", { status: 200 }));
    const error = await client.request("GET", "/v1/me", { schema }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiUnreachableError);
    expect(log).toHaveBeenCalledTimes(1);
    // A JSON syntax error quotes the text it could not read.
    expect(inspect([log.mock.calls, error], { depth: 10, showHidden: true })).not.toContain("secret-marker");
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

describe("createApiClient when nothing answers", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const never = () => new Promise<never>(() => {});
  /** A response whose headers arrive and whose body never ends. */
  const stalledBody = () => new Response(new ReadableStream({ start() {} }), { status: 200 });

  it.each([
    ["the response", never],
    ["the end of the body", stalledBody],
  ])("gives up after 35 seconds of waiting for %s, aborts it, and leaves no timer", async (_what, respond) => {
    const { client, fetch, onUnauthenticated } = setup(respond);
    const outcome = vi.fn();
    void client.request("POST", "/v1/members", { schema, body: {} }).catch(outcome);
    await vi.advanceTimersByTimeAsync(34_999);
    expect(outcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toHaveBeenCalledWith(expect.any(ApiUnreachableError));
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(onUnauthenticated).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up on a token that never comes, and sends nothing if it comes later", async () => {
    let answer!: (headers: Record<string, string>) => void;
    const { client, fetch } = setup(
      () => json(200, { name: "Kid 1" }),
      () => new Promise((resolve) => (answer = resolve)),
    );
    const outcome = vi.fn();
    void client.request("DELETE", "/v1/members/1", { schema }).catch(outcome);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(outcome).toHaveBeenCalledWith(expect.any(ApiUnreachableError));
    answer({ authorization: "Bearer t" });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("leaves no timer after an answer, a refusal or a failure", async () => {
    await setup(() => json(200, { name: "Kid 1" })).client.request("GET", "/v1/me", { schema });
    await setup(unauthenticated).client.request("GET", "/v1/me", { schema }).catch(() => {});
    await setup(() => Promise.reject(new TypeError("Failed to fetch"))).client.request("GET", "/v1/me", { schema }).catch(() => {});
    expect(vi.getTimerCount()).toBe(0);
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
