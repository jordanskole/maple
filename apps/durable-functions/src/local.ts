import { registries } from "@maple/library";
import { appendRunEvent, type FileStore } from "@maple/datasets";
import type { GoogleClient, SecretStore } from "@maple/gmail";
import type { PrismaClient } from "@maple/prisma";
import { InMemoryRunner } from "./adapters/in-memory/run-context.js";
import { loadAutomation } from "./definitions/prisma-definitions.js";
import { createHouseholdAccess } from "./household/access.js";
import { createPrismaInstanceStore } from "./instances/prisma-store.js";
import { runReactor } from "./reactor.js";
import { runStarter, type StarterInput } from "./starter.js";

/**
 * "Run now" on this machine: the same starter and reactor as when deployed, in this
 * process. Two differences: waits finish at once, and a run is lost if the process stops.
 * `secrets` and `google` are the caller's, so mail actions read the same tokens and dev client as its API.
 */
export function createLocalStarter({
  prisma,
  store,
  secrets,
  google,
}: {
  prisma: PrismaClient;
  store: FileStore;
  secrets: SecretStore;
  google: () => Promise<GoogleClient | null>;
}): (input: StarterInput) => Promise<void> {
  const instances = createPrismaInstanceStore(prisma);
  return async (input) => {
    await runStarter(input, {
      loadAutomation: (id) => loadAutomation(prisma, id),
      startRun: (executionName, run) =>
        new InMemoryRunner().run(executionName, (ctx) =>
          runReactor(ctx, run, {
            instances,
            registries,
            recorder: { append: (event, runStartedAt) => appendRunEvent(store, event, runStartedAt) },
            executionName,
            household: (pinned) => createHouseholdAccess({ prisma, files: store, secrets, google }, pinned),
          }),
        ),
      now: () => new Date(),
    });
  };
}
