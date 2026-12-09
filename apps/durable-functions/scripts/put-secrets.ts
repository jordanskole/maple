import { PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { REGION } from "./env.js";

/** Copy NEON_DATABASE_URL_POOLED from .env into the SecureString parameter the functions read. Prints no secret. */
const PARAMETER = "/maple/runner/database-url";
const value = process.env.NEON_DATABASE_URL_POOLED;
if (!value) throw new Error("NEON_DATABASE_URL_POOLED is not set in .env");
await new SSMClient({ region: REGION }).send(
  new PutParameterCommand({ Name: PARAMETER, Type: "SecureString", Value: value, Overwrite: true, Tier: "Standard" }),
);
console.log(`Wrote ${PARAMETER} (SecureString, standard tier).`);
