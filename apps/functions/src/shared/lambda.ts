// What every AWS entry shares: who is calling, and starting the app once per container.
import { handle, type APIGatewayProxyResult, type LambdaContext, type LambdaEvent } from "@hono/aws-lambda";
import { CLAIMS } from "@maple/identity/aws";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "./caller.js";
import { toErrorResponse } from "./errors.js";

const VerifiedEventSchema = z.object({
  requestContext: z.object({
    authorizer: z.object({ jwt: z.object({ claims: z.object({ [CLAIMS.memberId]: z.string() }) }) }),
  }),
});

/**
 * The member id from the claims API Gateway verified, and from nowhere else in the event.
 * Null when there is none: an access token, for example, passes the authorizer but has no member id.
 */
export function memberIdFromClaims(event: unknown): string | null {
  const result = VerifiedEventSchema.safeParse(event);
  return result.success ? result.data.requestContext.authorizer.jwt.claims[CLAIMS.memberId] : null;
}

export const memberIdOf = (c: Context): string | null => memberIdFromClaims(c.env.event);

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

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
