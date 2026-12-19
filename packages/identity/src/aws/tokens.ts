import { CognitoJwtVerifier } from "aws-jwt-verify";
import {
  FailedAssertionError,
  FetchError,
  JwkInvalidKtyError,
  JwkInvalidUseError,
  JwkValidationError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwtBaseError,
  NotSupportedError,
  WaitPeriodNotYetEndedJwkError,
} from "aws-jwt-verify/error";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import { CLAIMS } from "./claims.js";

/** Who a verified token speaks for. `clientId` is the app's, or null for the web app. */
export type TokenIdentity = { memberId: string; clientId: string | null };

/** Null for a missing or bad token. Throws when Cognito's keys can't be read: that says nothing about the token. */
export type TokenVerifier = (authorization: string | undefined) => Promise<TokenIdentity | null>;

const BEARER = /^Bearer +(\S+)$/i;

/**
 * True for errors that mean the keys, or our setup, are wrong rather than the token. They must surface as
 * a 500, because a 401 would sign the web app out. `FailedAssertionError` is also the parent of the
 * bad-token errors, so the two key ones are listed before it.
 * `ParameterValidationError` is not here: while verifying, it only means the token's issuer isn't ours.
 */
function isKeyProblem(error: Error): boolean {
  if (error instanceof JwkInvalidKtyError || error instanceof JwkInvalidUseError) return true;
  if (error instanceof FailedAssertionError) return false;
  return (
    error instanceof FetchError ||
    error instanceof WaitPeriodNotYetEndedJwkError ||
    error instanceof JwksValidationError ||
    error instanceof JwkValidationError ||
    error instanceof JwksNotAvailableInCacheError ||
    error instanceof NotSupportedError ||
    !(error instanceof JwtBaseError)
  );
}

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
  const verifier = CognitoJwtVerifier.create(
    { userPoolId: options.userPoolId, tokenUse: null, clientId: null },
    fetchKeys ? { jwksCache: new SimpleJwksCache({ fetcher: { fetch: fetchKeys } }) } : undefined,
  );

  return async (authorization) => {
    const token = authorization === undefined ? undefined : BEARER.exec(authorization)?.[1];
    if (token === undefined) return null;

    let payload;
    try {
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
      return typeof clientId === "string" && clientId !== options.webClientId ? { memberId, clientId } : null;
    }
    return null;
  };
}
