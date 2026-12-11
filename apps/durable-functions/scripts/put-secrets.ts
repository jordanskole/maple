import { PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { REGION } from "./env.js";

/**
 * Copy the Neon connection strings from .env into the SecureString parameters. Prints no secret.
 * - NEON_DATABASE_URL_POOLED → /maple/runner/database-url, read by the runner's functions.
 * - NEON_DATABASE_URL (direct) → /maple/deploy/migrate-database-url, read by the deploy workflow for
 *   `prisma migrate deploy` (Prisma Migrate cannot run through Neon's pooler).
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
