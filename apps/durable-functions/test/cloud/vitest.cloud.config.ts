import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Run by hand against the deployed stack: AWS_PROFILE must name the project's profile.
config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });

export default defineConfig({
  root: path.resolve(import.meta.dirname, "../.."),
  test: {
    include: ["test/cloud/**/*.cloud.test.ts"],
    testTimeout: 300_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
