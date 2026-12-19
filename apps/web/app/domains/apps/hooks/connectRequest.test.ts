import { describe, expect, it } from "vitest";
import { authorizeUrl, errorUrl, readConnectRequest } from "./connectRequest";

const BASE = { client_id: "c", redirect_uri: "https://a.example/cb?x=1", response_type: "code" };
const read = (params: Record<string, string>) => readConnectRequest(`?${new URLSearchParams(params)}`)!;
const queryOf = (url: string) => Object.fromEntries(new URL(url).searchParams);

it.each(["123", "1e3", "12345678901234567890", "true", '{"a":1}', "a+b/c==", "é &=", ""])("gives back the state %s exactly", (state) => {
  const request = read({ ...BASE, state });
  expect(new URL(authorizeUrl("https://login.example", request)).searchParams.get("state")).toBe(state);
  const back = new URL(errorUrl(request, "access_denied"));
  expect([back.searchParams.get("x"), back.searchParams.get("error"), back.searchParams.get("state")]).toEqual(["1", "access_denied", state]);
});

describe("authorizeUrl", () => {
  it("passes on PKCE, leaves out what wasn't sent, and replaces the app's own scope", () => {
    const request = read({ ...BASE, scope: "openid admin", code_challenge: "abc", code_challenge_method: "S256", prompt: "none" });
    const url = authorizeUrl("https://login.example/", request);
    expect(url.startsWith("https://login.example/oauth2/authorize?")).toBe(true);
    expect(queryOf(url)).toEqual({ ...BASE, scope: "maple/api", code_challenge: "abc", code_challenge_method: "S256" });
    expect(queryOf(authorizeUrl("https://login.example", read(BASE)))).toEqual({ ...BASE, scope: "maple/api" });
  });
});

describe("errorUrl", () => {
  it.each([
    ["https://a.example", "https://a.example?error=access_denied"],
    ["https://a.example/cb", "https://a.example/cb?error=access_denied"],
    ["https://a.example/cb?", "https://a.example/cb?error=access_denied"],
    ["https://a.example/cb?flag&x=a%20b", "https://a.example/cb?flag&x=a%20b&error=access_denied"],
    ["http://localhost:8976/cb", "http://localhost:8976/cb?error=access_denied"],
  ])("adds to %s without changing it", (redirect_uri, expected) => {
    expect(errorUrl(read({ ...BASE, redirect_uri }), "access_denied")).toBe(expected);
  });
});

describe("readConnectRequest", () => {
  it("is null when client_id or redirect_uri is missing or sent twice", () => {
    for (const search of [
      "",
      "?client_id=c",
      "?redirect_uri=https://a.example",
      "?client_id=&redirect_uri=https://a.example",
      "?client_id=c&redirect_uri=",
      "?client_id=c&client_id=d&redirect_uri=https://a.example",
      "?client_id=c&redirect_uri=https://a.example&redirect_uri=https://b.example",
    ]) {
      expect(readConnectRequest(search), search).toBeNull();
    }
  });

  it("reads a request with nothing else in it", () => {
    expect(readConnectRequest("?client_id=c&redirect_uri=https%3A%2F%2Fa.example")).toEqual({
      clientId: "c",
      redirectUri: "https://a.example",
      responseType: "",
      state: null,
      codeChallenge: null,
      codeChallengeMethod: null,
    });
  });
});
