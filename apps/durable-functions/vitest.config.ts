import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Local tests use the Docker Postgres from the repo-root .env (DATABASE_URL).
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/in-memory/**/*.test.ts", "test/local-runner/**/*.test.ts", "test/lint/**/*.test.ts"],
    fileParallelism: false,
  },
});
