import path from "node:path";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "~": path.resolve(import.meta.dirname, "app"),
    },
  },
  server: {
    proxy: { "/api": "http://127.0.0.1:3100", "/v1": "http://127.0.0.1:3200" },
  },
  plugins: [
    tanstackStart({
      srcDirectory: "app",
      spa: {
        enabled: true,
      },
      prerender: {
        enabled: false,
      },
    }),
    viteReact(),
  ],
});
