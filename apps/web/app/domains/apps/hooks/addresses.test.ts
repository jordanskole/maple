import { expect, it } from "vitest";
import { connectUrl, tokenUrl } from "./addresses";

it("gives an app the Allow page's address with no trailing slash, which the router would rewrite", () => {
  expect(connectUrl("https://maple.example")).toBe("https://maple.example/connect");
  expect(connectUrl("http://localhost:3000")).toBe("http://localhost:3000/connect");
});

it.each(["https://login.example", "https://login.example/"])("finds the token URL on the sign-in server %s", (domain) => {
  expect(tokenUrl(domain)).toBe("https://login.example/oauth2/token");
});
