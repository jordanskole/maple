import path from "node:path";
import { config } from "dotenv";

// Load the repo-root .env before anything reads DATABASE_URL.
config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const { createPrismaClient } = await import("@maple/prisma");
const { createApp } = await import("./app.js");
const { buildStrandsAgent } = await import("./build.js");
const { RunRegistry } = await import("./runs.js");

const app = createApp({
  prisma: createPrismaClient(),
  registry: new RunRegistry(),
  streamFor: (loaded, prompt, signal) => buildStrandsAgent(loaded).stream(prompt, { cancelSignal: signal }),
});

const port = Number(process.env.PORT ?? 3100);
app.listen(port, () => {
  console.log(`agents server listening on :${port}`);
});
