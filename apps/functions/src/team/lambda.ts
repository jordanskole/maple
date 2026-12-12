// The AWS entry: the same app as locally, behind an API Gateway HTTP API whose JWT authorizer has verified the token.
import { handle, type APIGatewayProxyResult, type LambdaContext, type LambdaEvent } from "@hono/aws-lambda";
import { CLAIMS, cognitoAccountStore, generatePassword, loadPrisma, prismaLinkStore } from "@maple/identity/aws";
import { z } from "zod";
import { toErrorResponse } from "../shared/errors.js";
import { createTeamApp } from "./app.js";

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

async function startApp() {
  const userPoolId = process.env.USER_POOL_ID;
  if (!userPoolId) throw new Error("USER_POOL_ID is not set");
  const prisma = await loadPrisma();
  return handle(
    createTeamApp({
      prisma,
      accounts: { store: cognitoAccountStore({ userPoolId }), links: prismaLinkStore(prisma), generatePassword },
      memberIdOf: (c) => memberIdFromClaims(c.env.event),
    }),
  );
}

// Started once per container. A failed start is not kept, so the next request tries again.
let app: Awaited<ReturnType<typeof startApp>> | undefined;

export async function handler(event: LambdaEvent, context: LambdaContext): Promise<APIGatewayProxyResult> {
  try {
    app ??= await startApp();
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
}
