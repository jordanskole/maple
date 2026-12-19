import { JwtVerifier } from "aws-jwt-verify";
import {
  FetchError,
  JwkInvalidKtyError,
  JwkInvalidUseError,
  JwkValidationError,
  JwksValidationError,
  JwtBaseError,
  NotSupportedError,
  WaitPeriodNotYetEndedJwkError,
} from "aws-jwt-verify/error";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import { decomposeUnverifiedJwt } from "aws-jwt-verify/jwt";
import { CLAIMS } from "./claims.js";

/** Who a verified token speaks for. `clientId` is the app's, or null for the web app. */
export type TokenIdentity = { memberId: string; clientId: string | null };

/** Null for a missing or bad token. Throws when Cognito's keys can't be read: that says nothing about the token. */
export type TokenVerifier = (authorization: string | undefined) => Promise<TokenIdentity | null>;

const BEARER = /^Bearer +(\S+)$/i;

/**
 * The library's errors that mean the keys, or our setup, are wrong rather than the token. They must
 * surface as a 500, because a 401 would sign the web app out. Anything that isn't one of the library's
 * own errors counts too. Every other library error is about the token. (`ParameterValidationError` is
 * the library refusing its own settings, which happens when the verifier is created, not while verifying.)
 */
const KEY_ERRORS = [
  FetchError,
  WaitPeriodNotYetEndedJwkError,
  JwksValidationError,
  JwkValidationError,
  JwkInvalidKtyError,
  JwkInvalidUseError,
  NotSupportedError,
];

function isKeyProblem(error: Error): boolean {
  return !(error instanceof JwtBaseError) || KEY_ERRORS.some((keyError) => error instanceof keyError);
}

const USER_POOL_ID = /^(?<region>[a-z]{2}(?:-[a-z]+)+-\d)_[A-Za-z0-9]+$/;

/**
 * Accepts exactly two kinds of token from the pool: the web client's ID token (`clientId: null`) and an
 * access token from any other client (`clientId` is that client). `aws-jwt-verify` checks signature,
 * issuer and expiry; whether the client is a registered app the person allowed is checked later.
 * Create it once per container so the pool's keys stay cached.
 */
export function cognitoTokenVerifier(options: {
  userPoolId: string;
  webClientId: string;
  /** For tests. Fetches the pool's JWKS document. */
  fetchKeys?: (uri: string) => Promise<ArrayBuffer>;
}): TokenVerifier {
  const { fetchKeys } = options;
  const region = USER_POOL_ID.exec(options.userPoolId)?.groups?.["region"];
  if (region === undefined) throw new Error("Not a Cognito user pool id");
  // Only the issuer the gateway pins. The library's Cognito verifier also accepts a second,
  // "issuer-cognito-idp" one, with a JWKS address of its own.
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${options.userPoolId}`;
  const verifier = JwtVerifier.create(
    { issuer, jwksUri: `${issuer}/.well-known/jwks.json`, audience: null },
    fetchKeys ? { jwksCache: new SimpleJwksCache({ fetcher: { fetch: fetchKeys } }) } : undefined,
  );

  return async (authorization) => {
    const token = authorization === undefined ? undefined : BEARER.exec(authorization)?.[1];
    if (token === undefined) return null;

    let payload;
    try {
      // With one issuer configured the library looks for the token's key before it checks `iss`, and a
      // key it can't find starts its 10 second wait. This early read only ever refuses: it never
      // accepts. The library's own issuer check still runs below.
      if (decomposeUnverifiedJwt(token).payload.iss !== issuer) return null;
      payload = await verifier.verify(token);
    } catch (error: unknown) {
      // Rethrown as it is: the library's errors never hold the token (it is only added on request).
      if (!(error instanceof Error) || isKeyProblem(error)) throw error;
      return null;
    }

    const memberId = payload[CLAIMS.memberId];
    if (typeof memberId !== "string" || memberId === "") return null;

    if (payload.token_use === "id") {
      return payload.aud === options.webClientId ? { memberId, clientId: null } : null;
    }
    if (payload.token_use === "access") {
      const clientId = payload.client_id;
      return typeof clientId === "string" && clientId !== "" && clientId !== options.webClientId ? { memberId, clientId } : null;
    }
    return null;
  };
}
