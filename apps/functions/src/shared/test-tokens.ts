// For tests: tokens as Cognito signs them, from a key made for this run.
import { createPublicKey, createSign, generateKeyPairSync } from "node:crypto";

export const TEST_POOL = { userPoolId: "us-east-2_AbCdEf123", webClientId: "web-client" };

const KID = "test-key";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** The pool's public keys, as its JWKS address serves them. */
export async function testKeys(): Promise<ArrayBuffer> {
  const jwk = createPublicKey(privateKey).export({ format: "jwk" });
  return new TextEncoder().encode(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: "RS256", use: "sig" }] })).buffer;
}

function bearer(claims: Record<string, string>): string {
  const now = Math.floor(Date.now() / 1000);
  const iss = `https://cognito-idp.us-east-2.amazonaws.com/${TEST_POOL.userPoolId}`;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "RS256", kid: KID, typ: "JWT" })}.${encode({ iss, iat: now - 60, exp: now + 3600, ...claims })}`;
  return `Bearer ${input}.${createSign("RSA-SHA256").update(input).sign(privateKey).toString("base64url")}`;
}

/** The web app's ID token, as an `authorization` header. */
export const webToken = (memberId: string) =>
  bearer({ token_use: "id", aud: TEST_POOL.webClientId, "maple:memberId": memberId });

/** An app's access token, as an `authorization` header. */
export const appToken = (memberId: string, clientId: string) =>
  bearer({ token_use: "access", client_id: clientId, "maple:memberId": memberId });
