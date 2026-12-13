import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "~": path.resolve(import.meta.dirname, "app"),
    },
  },
  test: {
    // Component tests (*.test.tsx) start with `// @vitest-environment jsdom`.
    include: ["app/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
  },
});
