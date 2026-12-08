import path from "node:path";
import { config } from "dotenv";

/** Load the repo-root .env (gitignored). Never print its values. */
config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

export const REGION = process.env.AWS_REGION ?? "us-east-2";
export const STACK_NAME = "MapleRunner";

export function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

/** The database a script targets: local Docker Postgres or Neon (direct connection). */
export function databaseUrl(): string {
  const target = arg("target") ?? "local";
  const name = target === "neon" ? "NEON_DATABASE_URL" : target === "local" ? "DATABASE_URL" : undefined;
  if (!name) throw new Error(`--target must be local or neon, not ${target}`);
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set in .env`);
  return url;
}
