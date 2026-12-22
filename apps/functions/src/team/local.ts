// The dev entry: the same app as on AWS, served by Node on loopback. The only file that accepts
// x-maple-dev-member and x-maple-dev-app.
import path from "node:path";
import { config } from "dotenv";
import type { ChatDeps } from "@maple/chat";
import type { AppsDeps } from "../apps/apps.js";
import type { AutomationDeps } from "../automations/automations.js";
import type { RunsDeps } from "../automations/runs.js";
import type { MailboxDeps } from "../mailboxes/mailboxes.js";
import type { TeamDeps } from "./members.js";

// Load the repo-root .env before anything reads DATABASE_URL.
config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });

const { serve } = await import("@hono/node-server");
const { memoryAccountStore, memoryAppClientStore, memoryLinkStore } = await import("@maple/identity/aws");
const { createPrismaClient } = await import("@maple/prisma");
const { createLocalStarter } = await import("@maple/durable-functions/local");
const { localFileStore } = await import("@maple/datasets");
const { fileSecretStore } = await import("@maple/gmail");
const { APP_ROUTES } = await import("../apps/routes.js");
const { AUTOMATION_ROUTES } = await import("../automations/routes.js");
const { CHAT_ROUTES } = await import("../chat/routes.js");
const { HOUSEHOLD_ROUTES } = await import("../household/routes.js");
const { CALENDAR_ROUTES } = await import("../calendar/routes.js");
const { MAILBOX_ROUTES } = await import("../mailboxes/routes.js");
const { RUNS_ROUTES } = await import("../automations/runs-routes.js");
const { createApi } = await import("../shared/api.js");
const { TEAM_ROUTES } = await import("./app.js");
const { assertLoopback } = await import("./loopback.js");

const host = process.env.FUNCTIONS_HOST || "127.0.0.1";
const port = Number(process.env.PORT ?? 3200);
assertLoopback(host);

const prisma = createPrismaClient();
const store = localFileStore(path.resolve(import.meta.dirname, "../../../../.data/datasets"));
// Mailbox tokens in a gitignored folder. The dev Google client is a second Google project, so disconnecting here
// never revokes the live site's access.
const secrets = fileSecretStore(path.resolve(import.meta.dirname, "../../../../.data/secrets"));
const devClientId = process.env.GOOGLE_DEV_CLIENT_ID;
const devClientSecret = process.env.GOOGLE_DEV_CLIENT_SECRET;
const devClient = devClientId && devClientSecret ? { clientId: devClientId, clientSecret: devClientSecret } : null;
const google = async () => devClient;
// Runs read mail with the same tokens and client as the API.
const startLocalRun = createLocalStarter({ prisma, store, secrets, google });

const app = createApi<TeamDeps & AutomationDeps & RunsDeps & ChatDeps & AppsDeps & MailboxDeps>([
  ...TEAM_ROUTES,
  ...AUTOMATION_ROUTES,
  ...RUNS_ROUTES,
  ...CHAT_ROUTES,
  ...HOUSEHOLD_ROUTES,
  ...CALENDAR_ROUTES,
  ...APP_ROUTES,
  ...MAILBOX_ROUTES,
], {
  prisma,
  secrets,
  google,
  webOrigins: ["http://localhost:3000"],
  // In-memory accounts: nothing reaches AWS, and usernames are forgotten on restart.
  accounts: { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => crypto.randomUUID() },
  // Registered apps get a client id and secret that no sign-in server knows.
  appClients: memoryAppClientStore(),
  store,
  putSchedule: async () => {},
  deleteSchedule: async () => {},
  // Not awaited: as on AWS, the answer doesn't wait for the run.
  startRun: async (input) => void startLocalRun(input).catch((error: unknown) => console.error("Run failed to start:", error)),
  // Stands in for a token. An app's client id needs a member, and then a real grant, as on AWS.
  identityOf: async (c) => {
    const memberId = c.req.header("x-maple-dev-member");
    return memberId === undefined ? null : { memberId, clientId: c.req.header("x-maple-dev-app") ?? null };
  },
});

serve({ fetch: app.fetch, hostname: host, port }, () => {
  console.log(`functions API listening on ${host}:${port}`);
  console.log("Schedules don't fire locally. Use Run now.");
});
