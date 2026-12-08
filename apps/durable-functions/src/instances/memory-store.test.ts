import { describe } from "vitest";
import { createMemoryInstanceStore } from "./memory-store.js";
import { instanceStoreContract } from "./store-contract.js";

describe("memory InstanceStore", () => {
  instanceStoreContract(async () => ({
    store: createMemoryInstanceStore(),
    definitionId: "019b0000-0000-7000-8000-000000000003",
    versionId: "019b0000-0000-7000-8000-000000000001",
    nextVersionId: "019b0000-0000-7000-8000-000000000004",
    householdId: "019b0000-0000-7000-8000-000000000002",
  }));
});
