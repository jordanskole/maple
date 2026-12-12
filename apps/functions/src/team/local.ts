// The dev entry: the same app as on AWS, served by Node on loopback. The only file that accepts x-maple-dev-member.
import path from "node:path";
import { config } from "dotenv";

// Load the repo-root .env before anything reads DATABASE_URL.
config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });

const { serve } = await import("@hono/node-server");
const { memoryAccountStore, memoryLinkStore } = await import("@maple/identity/aws");
const { createPrismaClient } = await import("@maple/prisma");
const { createTeamApp } = await import("./app.js");
const { assertLoopback } = await import("./loopback.js");

const host = process.env.FUNCTIONS_HOST || "127.0.0.1";
const port = Number(process.env.PORT ?? 3200);
assertLoopback(host);

const app = createTeamApp({
  prisma: createPrismaClient(),
  // In-memory accounts: nothing reaches AWS, and usernames are forgotten on restart.
  accounts: { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => crypto.randomUUID() },
  memberIdOf: (c) => c.req.header("x-maple-dev-member") ?? null,
});

serve({ fetch: app.fetch, hostname: host, port }, () => {
  console.log(`functions API listening on ${host}:${port}`);
});
