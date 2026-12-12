import path from "node:path";
import { config } from "dotenv";

// Load the repo-root .env before anything reads DATABASE_URL.
config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const { localFileStore } = await import("@maple/datasets");
const { createPrismaClient } = await import("@maple/prisma");
const { createApp } = await import("./app.js");
const { buildStrandsAgent } = await import("./build.js");
const { RunRegistry } = await import("./runs.js");

const maxOpenRuns = process.env.AGENTS_MAX_RUNS ? Number(process.env.AGENTS_MAX_RUNS) : undefined;
if (maxOpenRuns !== undefined && !(Number.isInteger(maxOpenRuns) && maxOpenRuns > 0)) {
  throw new Error("AGENTS_MAX_RUNS must be a positive whole number");
}

const runTimeoutMs = process.env.AGENTS_RUN_TIMEOUT_MS ? Number(process.env.AGENTS_RUN_TIMEOUT_MS) : undefined;
if (runTimeoutMs !== undefined && !(Number.isInteger(runTimeoutMs) && runTimeoutMs > 0)) {
  throw new Error("AGENTS_RUN_TIMEOUT_MS must be a positive whole number");
}

const app = createApp({
  prisma: createPrismaClient(),
  // The folder the local API uses, so both read and write the same rooms.
  store: localFileStore(path.resolve(import.meta.dirname, "../../../.data/datasets")),
  registry: new RunRegistry({ maxOpenRuns, runTimeoutMs }),
  streamFor: (loaded, prompt, signal) => buildStrandsAgent(loaded).stream(prompt, { cancelSignal: signal }),
});

const isLoopback = (host: string) => host === "localhost" || host === "::1" || /^127\./.test(host);

// The routes have no auth yet, so listen on loopback unless told otherwise.
const host = process.env.AGENTS_HOST || "127.0.0.1";
const port = Number(process.env.PORT ?? 3100);
if (!isLoopback(host)) {
  console.warn(`AGENTS_HOST=${host} is not a loopback address: the agents server has no auth, so anyone who can reach it can run agents`);
}
app.listen(port, host, () => {
  console.log(`agents server listening on ${host}:${port}`);
});
