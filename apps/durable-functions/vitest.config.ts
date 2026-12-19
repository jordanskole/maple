import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Local tests use the Docker Postgres from the repo-root .env (DATABASE_URL).
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

export default defineConfig({
  test: {
    // One suite at a time on the shared database.
    globalSetup: "../../packages/prisma/src/test-turns.ts",
    include: ["src/**/*.test.ts", "test/in-memory/**/*.test.ts", "test/local-runner/**/*.test.ts", "test/lint/**/*.test.ts"],
    fileParallelism: false,
  },
});
