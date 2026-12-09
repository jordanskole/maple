import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { mockClient } from "aws-sdk-client-mock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ssm = mockClient(SSMClient);

beforeEach(() => {
  ssm.reset();
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("DATABASE_URL_PARAMETER", "/maple/runner/database-url");
});
afterEach(() => vi.unstubAllEnvs());

describe("loadDatabaseUrl", () => {
  it("tries again after a failed load instead of caching the failure", async () => {
    const { loadDatabaseUrl } = await import("./config.js");
    ssm.on(GetParameterCommand).rejectsOnce(new Error("ParameterNotFound")).resolves({ Parameter: { Value: "postgres-url" } });
    await expect(loadDatabaseUrl()).rejects.toThrow("ParameterNotFound");
    await expect(loadDatabaseUrl()).resolves.toBe("postgres-url");
  });

  it("caches a successful load", async () => {
    const { loadDatabaseUrl } = await import("./config.js");
    ssm.on(GetParameterCommand).resolves({ Parameter: { Value: "postgres-url" } });
    await loadDatabaseUrl();
    await loadDatabaseUrl();
    expect(ssm.commandCalls(GetParameterCommand)).toHaveLength(1);
  });
});

describe("cacheUntilRejected", () => {
  it("keeps a resolved value and drops a rejected one", async () => {
    const { cacheUntilRejected } = await import("./config.js");
    let calls = 0;
    const load = cacheUntilRejected(async () => {
      calls += 1;
      if (calls === 1) throw new Error("first");
      return calls;
    });
    await expect(load()).rejects.toThrow("first");
    await expect(load()).resolves.toBe(2);
    await expect(load()).resolves.toBe(2);
  });
});
