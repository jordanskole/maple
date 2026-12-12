import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// The database test uses the Docker Postgres from the repo-root .env (DATABASE_URL), and is skipped without it.
const env = path.resolve(import.meta.dirname, "../../.env");
if (existsSync(env)) process.loadEnvFile(env);

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
  },
});
