import { createPublicKey, createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { cognitoTokenVerifier } from "./tokens.js";

const USER_POOL_ID = "us-east-2_AbCdEf123";
const ISSUER = `https://cognito-idp.us-east-2.amazonaws.com/${USER_POOL_ID}`;
const GLOBAL_ISSUER = `https://issuer-cognito-idp.us-east-2.amazonaws.com/${USER_POOL_ID}`;
const WEB_CLIENT = "web-client";
const APP_CLIENT = "app-1";
const MEMBER_ID = "0192f0c4-7a5e-7c3a-8f55-3d2b1c4e9a10";
const KID = "key-1";

const encode = (value: object | Buffer): string =>
  (Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))).toString("base64url");

function newKey(): KeyObject {
  return generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
}

const signingKey = newKey();

function sign(
  claims: Record<string, string | number | undefined>,
  { key = signingKey, kid = KID }: { key?: KeyObject; kid?: string } = {},
): string {
  const input = `${encode({ alg: "RS256", kid, typ: "JWT" })}.${encode(claims)}`;
  const signature = createSign("RSA-SHA256").update(input).sign(key);
  return `${input}.${encode(signature)}`;
}

function jwksFor(key: KeyObject, kid = KID): ArrayBuffer {
  const jwk = createPublicKey(key).export({ format: "jwk" });
  const bytes = Buffer.from(JSON.stringify({ keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] }));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const now = () => Math.floor(Date.now() / 1000);

/** A valid claim set; each test changes the one thing it is about. */
const idClaims = (): Record<string, string | number | undefined> => ({
  sub: "cognito-sub",
  iss: ISSUER,
  aud: WEB_CLIENT,
  token_use: "id",
  "maple:memberId": MEMBER_ID,
  iat: now() - 60,
  exp: now() + 3600,
});
const accessClaims = (clientId = APP_CLIENT): Record<string, string | number | undefined> => ({
  sub: "cognito-sub",
  iss: ISSUER,
  client_id: clientId,
  token_use: "access",
  "maple:memberId": MEMBER_ID,
  iat: now() - 60,
  exp: now() + 3600,
});

function setUp(fetchKeys = vi.fn(async (_uri: string) => jwksFor(signingKey))) {
  const verify = cognitoTokenVerifier({ userPoolId: USER_POOL_ID, webClientId: WEB_CLIENT, fetchKeys });
  return { verify, fetchKeys };
}

const bearer = (token: string) => `Bearer ${token}`;

describe("cognitoTokenVerifier", () => {
  it("reads the member from the web app's ID token", async () => {
    const { verify } = setUp();
    expect(await verify(bearer(sign(idClaims())))).toEqual({ memberId: MEMBER_ID, clientId: null });
  });

  it("reads the member and the app from an app's access token", async () => {
    const { verify } = setUp();
    expect(await verify(bearer(sign(accessClaims())))).toEqual({ memberId: MEMBER_ID, clientId: APP_CLIENT });
  });

  it("accepts the scheme in any case", async () => {
    const { verify } = setUp();
    expect(await verify(`bearer ${sign(idClaims())}`)).toEqual({ memberId: MEMBER_ID, clientId: null });
  });

  it("fetches the keys from the pool's JWKS address, once", async () => {
    const { verify, fetchKeys } = setUp();
    await verify(bearer(sign(idClaims())));
    await verify(bearer(sign(accessClaims())));
    expect(fetchKeys).toHaveBeenCalledTimes(1);
    expect(fetchKeys.mock.calls[0]?.[0]).toBe(`${ISSUER}/.well-known/jwks.json`);
  });

  // Each token below is valid except for the one thing named.
  const cases: ReadonlyArray<[string, () => string | undefined]> = [
    ["no header", () => undefined],
    ["not Bearer", () => `Basic ${sign(idClaims())}`],
    ["no scheme", () => sign(idClaims())],
    ["garbage", () => bearer("not.a.token")],
    ["signed by another key", () => bearer(sign(idClaims(), { key: newKey() }))],
    ["another issuer", () => bearer(sign({ ...idClaims(), iss: "https://cognito-idp.us-east-2.amazonaws.com/us-east-2_Other" }))],
    ["expired", () => bearer(sign({ ...idClaims(), iat: now() - 7200, exp: now() - 3600 }))],
    ["the web client's access token", () => bearer(sign(accessClaims(WEB_CLIENT)))],
    ["an app's ID token", () => bearer(sign({ ...idClaims(), aud: APP_CLIENT }))],
    ["an access token with no maple:memberId", () => bearer(sign({ ...accessClaims(), "maple:memberId": undefined }))],
    ["an ID token with no maple:memberId", () => bearer(sign({ ...idClaims(), "maple:memberId": undefined }))],
    ["an empty maple:memberId", () => bearer(sign({ ...accessClaims(), "maple:memberId": "" }))],
    ["a maple:memberId that isn't text", () => bearer(sign({ ...accessClaims(), "maple:memberId": 7 }))],
    ["an access token with an empty client_id", () => bearer(sign({ ...accessClaims(""), client_id: "" }))],
    ["a token whose use is neither id nor access, from an app", () => bearer(sign({ ...accessClaims(), token_use: "refresh", client_id: APP_CLIENT }))],
    ["the pool's second, global-format issuer", () => bearer(sign({ ...idClaims(), iss: GLOBAL_ISSUER }))],
    ["a token that is neither ID nor access", () => bearer(sign({ ...idClaims(), token_use: "refresh" }))],
  ];
  it.each(cases)("answers null for %s", async (_name, header) => {
    const { verify } = setUp();
    expect(await verify(header())).toBeNull();
  });

  it("fetches nothing for a token naming the second issuer", async () => {
    const { verify, fetchKeys } = setUp();
    expect(await verify(bearer(sign({ ...idClaims(), iss: GLOBAL_ISSUER })))).toBeNull();
    expect(fetchKeys).not.toHaveBeenCalled();
  });

  it("answers null, fetching nothing, for a foreign issuer with a key id of its own, again and again", async () => {
    const { verify, fetchKeys } = setUp();
    const foreign = bearer(
      sign({ ...idClaims(), iss: "https://cognito-idp.us-east-2.amazonaws.com/us-east-2_Other" }, { kid: "foreign-key" }),
    );
    expect(await verify(foreign)).toBeNull();
    expect(await verify(foreign)).toBeNull();
    expect(fetchKeys).not.toHaveBeenCalled();
  });

  it("refuses a malformed pool id when it is created, not on the first request", () => {
    expect(() => cognitoTokenVerifier({ userPoolId: "not-a-pool", webClientId: WEB_CLIENT })).toThrow();
  });

  it("answers null for a key id the pool doesn't have, and still accepts a known one after", async () => {
    const { verify, fetchKeys } = setUp();
    expect(await verify(bearer(sign(idClaims(), { kid: "made-up" })))).toBeNull();
    // The keys are cached, so the library's wait period can't touch a valid user.
    expect(await verify(bearer(sign(idClaims())))).toEqual({ memberId: MEMBER_ID, clientId: null });
    expect(fetchKeys).toHaveBeenCalledTimes(1);
  });

  it("answers null for a token with no key id", async () => {
    const { verify } = setUp();
    const input = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(idClaims())}`;
    const signature = createSign("RSA-SHA256").update(input).sign(signingKey);
    expect(await verify(bearer(`${input}.${encode(signature)}`))).toBeNull();
  });

  it("throws when the keys can't be fetched, and again straight after", async () => {
    const { verify } = setUp(vi.fn(async (_uri: string): Promise<ArrayBuffer> => Promise.reject(new Error("network down"))));
    const header = bearer(sign(idClaims()));
    await expect(verify(header)).rejects.toThrow();
    await expect(verify(header)).rejects.toThrow();
  });

  it("throws when what the pool serves isn't a key set", async () => {
    const { verify } = setUp(vi.fn(async (_uri: string) => Buffer.from("{}").buffer));
    await expect(verify(bearer(sign(idClaims())))).rejects.toThrow();
  });

  it("throws, not null, when the library is still in its wait period", async () => {
    const { verify } = setUp();
    expect(await verify(bearer(sign(idClaims(), { kid: "made-up" })))).toBeNull();
    // A second key id the cache doesn't hold: the library refuses to look again for ten seconds.
    await expect(verify(bearer(sign(idClaims(), { kid: "another-made-up" })))).rejects.toThrow();
  });

  it("never puts any part of the token in the errors the library makes", async () => {
    const hasNoPart = (error: Error, token: string) => {
      const everything = inspect(error, { depth: null });
      for (const part of token.split(".")) expect(everything).not.toContain(part);
    };

    const waiting = setUp();
    await waiting.verify(bearer(sign(idClaims(), { kid: "made-up" })));
    const waitToken = sign(idClaims(), { kid: "another-made-up" });
    const waitError = await waiting.verify(bearer(waitToken)).catch((caught: Error) => caught);
    expect(waitError).toBeInstanceOf(Error);
    hasNoPart(waitError as Error, waitToken);

    const malformed = setUp(vi.fn(async (_uri: string) => Buffer.from("{}").buffer));
    const badKeysToken = sign(idClaims());
    const keysError = await malformed.verify(bearer(badKeysToken)).catch((caught: Error) => caught);
    expect(keysError).toBeInstanceOf(Error);
    hasNoPart(keysError as Error, badKeysToken);
  });
});
