// What every AWS entry shares: who is calling, and starting the app once per container.
import { handle, type APIGatewayProxyResult, type LambdaContext, type LambdaEvent } from "@hono/aws-lambda";
import { cognitoTokenVerifier, type TokenIdentity, type TokenVerifier } from "@maple/identity/aws";
import type { Context, Hono } from "hono";
import type { AppEnv } from "./caller.js";
import { toErrorResponse } from "./errors.js";

/**
 * Who is calling, from the request's own token once `verify` accepts it, and from nowhere else. In particular not from
 * the claims API Gateway puts on the event.
 */
export const identityFrom =
  (verify: TokenVerifier) =>
  (c: Context): Promise<TokenIdentity | null> =>
    verify(c.req.header("authorization"));

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** `identityFrom` on this deployment's user pool. Call it once, inside `start`, so a container fetches the keys once. */
export const cognitoIdentity = () =>
  identityFrom(cognitoTokenVerifier({ userPoolId: requireEnv("USER_POOL_ID"), webClientId: requireEnv("WEB_CLIENT_ID") }));

/** A Lambda handler for the app `start` makes. A failed start is not kept, so the next request tries again. */
export function lambdaHandler(start: () => Promise<Hono<AppEnv>>) {
  let app: ReturnType<typeof handle> | undefined;
  return async (event: LambdaEvent, context: LambdaContext): Promise<APIGatewayProxyResult> => {
    try {
      app ??= handle(await start());
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      return {
        statusCode: status,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        isBase64Encoded: false,
      };
    }
    return app(event, context);
  };
}
