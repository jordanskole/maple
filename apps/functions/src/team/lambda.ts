// The AWS entry: the same app as locally, behind an API Gateway HTTP API whose JWT authorizer has verified the token.
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { SchedulerClient } from "@aws-sdk/client-scheduler";
import { handle, type APIGatewayProxyResult, type LambdaContext, type LambdaEvent } from "@hono/aws-lambda";
import { CLAIMS, cognitoAccountStore, generatePassword, loadPrisma, prismaLinkStore } from "@maple/identity/aws";
import { z } from "zod";
import type { AutomationDeps } from "../automations/automations.js";
import { AUTOMATION_ROUTES } from "../automations/routes.js";
import { awsSchedules } from "../automations/schedules.js";
import { createApi } from "../shared/api.js";
import { toErrorResponse } from "../shared/errors.js";
import { TEAM_ROUTES } from "./app.js";
import type { TeamDeps } from "./members.js";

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

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function startApp() {
  const userPoolId = requireEnv("USER_POOL_ID");
  const starterArn = requireEnv("STARTER_ARN");
  const schedules = awsSchedules(new SchedulerClient({}), {
    group: requireEnv("SCHEDULE_GROUP"),
    targetArn: starterArn,
    roleArn: requireEnv("SCHEDULER_ROLE_ARN"),
  });
  const lambda = new LambdaClient({});
  const prisma = await loadPrisma();
  return handle(
    createApi<TeamDeps & AutomationDeps>([...TEAM_ROUTES, ...AUTOMATION_ROUTES], {
      prisma,
      accounts: { store: cognitoAccountStore({ userPoolId }), links: prismaLinkStore(prisma), generatePassword },
      ...schedules,
      startRun: async (input) => {
        await lambda.send(
          new InvokeCommand({ FunctionName: starterArn, InvocationType: "Event", Payload: new TextEncoder().encode(JSON.stringify(input)) }),
        );
      },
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
