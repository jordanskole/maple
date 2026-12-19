import { describe, expect, it } from "vitest";
import {
  AppIdResponseSchema,
  AppListResponseSchema,
  AppRequestResponseSchema,
  ConnectedAppsResponseSchema,
  RedirectUrlSchema,
  RegisterAppRequestSchema,
  RegisterAppResponseSchema,
} from "./apps.js";

describe("RedirectUrlSchema", () => {
  it.each([
    "https://a.example/cb", "http://localhost:8976/cb", "http://127.0.0.1:1/cb", "http://[::1]:1/cb",
    // Not the scheme's own default, so the parser keeps them.
    "https://a.example:80/cb", "http://localhost:443/cb", "https://a.example:4430/cb", "http://localhost:8080/cb", "https://a.example/cb:443",
  ])("accepts %s", (url) => {
    expect(RedirectUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    "http://a.example/cb",
    "http://localhost.evil.example/cb",
    // The parser rewrites these to a loopback host, but Cognito and the app's own request would use the text as typed.
    "http://127.1/cb",
    "http://0x7f.0.0.1/cb",
    "http://2130706433/cb",
    "http://LOCALHOST/cb",
    "http://[0:0:0:0:0:0:0:1]/cb",
    // The parser drops an empty port and leading zeros, so the address would be registered and never match.
    "http://localhost:/cb",
    "http://localhost:080/cb",
    "https://a.example:/cb",
    "https://a.example:080/cb",
    "http://localhost:0/cb", // nothing can listen there
    "https://a.example/cb#x",
    "https://a.example/cb#",
    "https://u:p@a.example/cb",
    "myapp://cb",
    "javascript:alert(1)",
    "/cb",
    "",
    // The URL parser would quietly repair each of these, and then no app's request would ever match it.
    " https://a.example/cb",
    "https://a.example/cb ",
    "https://a.example/cb\n",
    "https://a.example/c\tb",
    "https://a.example/cb\u200b",
    "https:\\\\a.example\\cb",
    "https://a.example\\cb",
    "https:a.example/cb",
    "https:///a.example/cb",
    "https://@a.example/cb",
  ])("refuses %s", (url) => {
    expect(RedirectUrlSchema.safeParse(url).success).toBe(false);
  });

  // The parser rewrites these, so an OAuth library that tidies the address would never match the one registered.
  it.each([
    ["https://a.example:443/cb", "a.example", "a.example:443"],
    ["https://a.example:443", "a.example", "a.example:443"],
    ["https://a.example:443?x=1", "a.example", "a.example:443"],
    ["http://localhost:80/cb", "localhost", "localhost:80"],
    ["http://[::1]:80/cb", "[::1]", "[::1]:80"],
    ["https://A.example/cb", "a.example", "A.example"],
    ["https://127.1/cb", "127.0.0.1", "127.1"],
    ["https://b\u00fccher.example/cb", "xn--bcher-kva.example", "b\u00fccher.example"],
    ["https://a.example:/cb", "a.example", "a.example:"],
    ["http://localhost:08080/cb", "localhost:8080", "localhost:08080"],
    ["http://LOCALHOST/cb", "localhost", "LOCALHOST"],
  ])("refuses %s, and says how to write it", (url, kept, typed) => {
    expect(RedirectUrlSchema.safeParse(url).error?.issues.map((issue) => issue.message)).toEqual([`Write the address with ${kept}, not ${typed}`]);
  });

  it("refuses port 0, and says why", () => {
    expect(RedirectUrlSchema.safeParse("http://localhost:0/cb").error?.issues.map((issue) => issue.message)).toEqual(["Use a port other than 0"]);
  });

  it.each(["https://a.example", "https://a.example/", "https://a.example/A/../b?x=%2f"])("keeps the path and query of %s as typed", (url) => {
    expect(RedirectUrlSchema.parse(url)).toBe(url);
  });

  it("refuses one over 1024 characters", () => {
    expect(RedirectUrlSchema.safeParse(`https://a.example/${"x".repeat(1024)}`).success).toBe(false);
  });
});

describe("RegisterAppRequestSchema", () => {
  const valid = { name: "  Cal  ", redirectUrls: ["https://a.example/cb"], scopes: ["read:calendar@household"] };

  it("trims the name", () => {
    expect(RegisterAppRequestSchema.parse(valid).name).toBe("Cal");
  });

  it("refuses no scopes, repeated scopes, and a scope apps may not have", () => {
    expect(RegisterAppRequestSchema.safeParse({ ...valid, scopes: [] }).success).toBe(false);
    expect(
      RegisterAppRequestSchema.safeParse({ ...valid, scopes: ["read:calendar@household", "read:calendar@household"] }).success,
    ).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, scopes: ["remove:member@household"] }).success).toBe(false);
  });

  it("refuses a bad name, no redirect URLs, repeated ones, and more than ten", () => {
    expect(RegisterAppRequestSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, name: "x".repeat(81) }).success).toBe(false);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: [] }).success).toBe(false);
    expect(
      RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: ["https://a.example/cb", "https://a.example/cb"] }).success,
    ).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`);
    expect(RegisterAppRequestSchema.safeParse({ ...valid, redirectUrls: eleven }).success).toBe(false);
  });
});

describe("what the API answers about apps", () => {
  const id = "01a252f3-3401-7a88-be25-3af006cb5f4e";
  // A scope the catalog no longer has: a stored one must never make the list unreadable.
  const scopes = ["read:calendar@household", "read:retired@household"];
  const at = "2026-12-18T12:00:00.000Z";
  const registered = {
    id,
    name: "Cal",
    clientId: "client",
    redirectUrls: ["https://a.example/cb"],
    scopes,
    registeredBy: null,
    registeredAt: at,
    people: 2,
  };
  const connected = { id, name: "Cal", scopes, allowedAt: at, lastUsedAt: null };

  it("reads every shape, with a scope the catalog doesn't have", () => {
    expect(AppListResponseSchema.parse({ apps: [registered] })).toEqual({ apps: [registered] });
    expect(RegisterAppResponseSchema.parse({ app: registered, clientSecret: "s" })).toEqual({ app: registered, clientSecret: "s" });
    expect(ConnectedAppsResponseSchema.parse({ apps: [connected] })).toEqual({ apps: [connected] });
    expect(AppRequestResponseSchema.parse({ id, name: "Cal", scopes })).toEqual({ id, name: "Cal", scopes });
    expect(AppIdResponseSchema.parse({ id })).toEqual({ id });
  });

  it.each([{ id: "app-1" }, { registeredAt: "yesterday" }, { people: 1.5 }])("refuses a registered app with %o", (wrong) => {
    expect(AppListResponseSchema.safeParse({ apps: [{ ...registered, ...wrong }] }).success).toBe(false);
  });

  it.each([{ id: "app-1" }, { allowedAt: "yesterday" }, { lastUsedAt: "never" }])("refuses a connected app with %o", (wrong) => {
    expect(ConnectedAppsResponseSchema.safeParse({ apps: [{ ...connected, ...wrong }] }).success).toBe(false);
  });

  it("refuses a registration without its secret, and an id that isn't a UUID", () => {
    expect(RegisterAppResponseSchema.safeParse({ app: registered }).success).toBe(false);
    expect(AppIdResponseSchema.safeParse({ id: "app-1" }).success).toBe(false);
    expect(AppRequestResponseSchema.safeParse({ id: "app-1", name: "Cal", scopes }).success).toBe(false);
  });
});
