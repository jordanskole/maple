import { S3Client } from "@aws-sdk/client-s3";
import { appendRunEvent, s3FileStore } from "@maple/datasets";
import type { ReactorDeps } from "../../reactor.js";
import { runnerLibraries } from "../../test-entries.js";
import { ENV, loadInstanceStore, requireEnv } from "./config.js";

/**
 * What the deployed reactor uses; test entries only when the stack sets
 * RUNNER_TEST_ENTRIES=on. Apart from `config.ts` because `@maple/datasets` brings
 * DuckDB, which only the reactor's Lambda has.
 */
export async function loadReactorDeps(): Promise<Omit<ReactorDeps, "executionName">> {
  const files = s3FileStore(new S3Client({}), requireEnv(ENV.datasetsBucket));
  return {
    instances: await loadInstanceStore(),
    registries: runnerLibraries({ testEntries: process.env[ENV.testEntries] === "on" }),
    recorder: { append: (event, runStartedAt) => appendRunEvent(files, event, runStartedAt) },
  };
}
