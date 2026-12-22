// The AWS entry: the same app as locally, behind an API Gateway HTTP API. It checks each request's token itself.
// The run log is not here: it has its own Lambda (`automations/runs-lambda.ts`).
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { SSMClient } from "@aws-sdk/client-ssm";
import { readGoogleClient, ssmSecretStore } from "@maple/gmail";
import { cognitoAccountStore, cognitoAppClientStore, generatePassword, loadPrisma, prismaLinkStore } from "@maple/identity/aws";
import type { AppsDeps } from "../apps/apps.js";
import { APP_ROUTES } from "../apps/routes.js";
import type { AutomationDeps } from "../automations/automations.js";
import { AUTOMATION_ROUTES } from "../automations/routes.js";
import { awsSchedules, schedulerClient } from "../automations/schedules.js";
import { CALENDAR_ROUTES } from "../calendar/routes.js";
import { HOUSEHOLD_ROUTES } from "../household/routes.js";
import { cachedGoogleClient, webOriginsFrom, type MailboxDeps } from "../mailboxes/mailboxes.js";
import { MAILBOX_ROUTES } from "../mailboxes/routes.js";
import { createApi } from "../shared/api.js";
import { cognitoIdentity, lambdaHandler, requireEnv } from "../shared/lambda.js";
import { TEAM_ROUTES } from "./app.js";
import type { TeamDeps } from "./members.js";

export const handler = lambdaHandler(async () => {
  const userPoolId = requireEnv("USER_POOL_ID");
  const identityOf = cognitoIdentity();
  const starterArn = requireEnv("STARTER_ARN");
  const schedules = awsSchedules(schedulerClient(), {
    group: requireEnv("SCHEDULE_GROUP"),
    targetArn: starterArn,
    roleArn: requireEnv("SCHEDULER_ROLE_ARN"),
  });
  const webOrigins = webOriginsFrom(requireEnv("WEB_URLS"));
  const lambda = new LambdaClient({});
  const secrets = ssmSecretStore(new SSMClient({}));
  const prisma = await loadPrisma();
  const routes = [...TEAM_ROUTES, ...AUTOMATION_ROUTES, ...HOUSEHOLD_ROUTES, ...CALENDAR_ROUTES, ...APP_ROUTES, ...MAILBOX_ROUTES];
  return createApi<TeamDeps & AutomationDeps & AppsDeps & MailboxDeps>(routes, {
    prisma,
    secrets,
    google: cachedGoogleClient(() => readGoogleClient(secrets)),
    webOrigins,
    accounts: { store: cognitoAccountStore({ userPoolId }), links: prismaLinkStore(prisma), generatePassword },
    appClients: cognitoAppClientStore({ userPoolId }),
    ...schedules,
    startRun: async (input) => {
      const payload = new TextEncoder().encode(JSON.stringify(input));
      await lambda.send(new InvokeCommand({ FunctionName: starterArn, InvocationType: "Event", Payload: payload }));
    },
    identityOf,
  });
});
