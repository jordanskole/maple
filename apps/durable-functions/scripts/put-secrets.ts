import { PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { REGION } from "./env.js";

/**
 * Copy the Neon connection strings from .env into the SecureString parameters. Prints no secret.
 * - NEON_DATABASE_URL_POOLED → /maple/runner/database-url, read by the runner's functions.
 * - NEON_DATABASE_URL (direct) → /maple/deploy/migrate-database-url, read by the deploy workflow for
 *   `prisma migrate deploy` (Prisma Migrate cannot run through Neon's pooler).
 * - GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET → /maple/google/oauth-client as JSON, read by the API and the reactor
 *   for Gmail. Written when both are set; setting only one is an error. The dev client (GOOGLE_DEV_*) is never uploaded.
 */
const parameters = [
  { name: "/maple/runner/database-url", variable: "NEON_DATABASE_URL_POOLED" },
  { name: "/maple/deploy/migrate-database-url", variable: "NEON_DATABASE_URL" },
] as const;

const missing = parameters.filter((p) => !process.env[p.variable]).map((p) => p.variable);
if (missing.length > 0) throw new Error(`Not set in .env: ${missing.join(", ")}. Nothing was written.`);

const ssm = new SSMClient({ region: REGION });
for (const { name, variable } of parameters) {
  await ssm.send(
    new PutParameterCommand({
      Name: name,
      Type: "SecureString",
      Value: process.env[variable],
      Overwrite: true,
      Tier: "Standard",
    }),
  );
  console.log(`Wrote ${name} (SecureString, standard tier).`);
}

const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
if (clientId && clientSecret) {
  await ssm.send(
    new PutParameterCommand({
      Name: "/maple/google/oauth-client",
      Type: "SecureString",
      Value: JSON.stringify({ clientId, clientSecret }),
      Overwrite: true,
      Tier: "Standard",
    }),
  );
  console.log("Wrote /maple/google/oauth-client (SecureString, standard tier).");
} else if (clientId || clientSecret) {
  throw new Error("Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither: /maple/google/oauth-client was not written.");
} else {
  console.log("Skipped /maple/google/oauth-client: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set.");
}
