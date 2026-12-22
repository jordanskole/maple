import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DeleteParameterCommand,
  GetParameterCommand,
  PutParameterCommand,
  SSMClient,
} from "@aws-sdk/client-ssm";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import {
  GOOGLE_CLIENT_PARAMETER,
  fileSecretStore,
  mailboxTokenName,
  readGoogleClient,
  ssmSecretStore,
} from "./secrets.js";

describe("fileSecretStore", () => {
  it("reads back what it wrote, null when missing, and deletes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gmail-"));
    const store = fileSecretStore(dir);
    const name = mailboxTokenName("m1", "b1");
    expect(await store.get(name)).toBeNull();
    await store.put(name, "tok");
    expect(await store.get(name)).toBe("tok");
    expect(
      (await stat(join(dir, "maple/members/m1/gmail/b1"))).mode & 0o777,
    ).toBe(0o600);
    await store.delete(name);
    expect(await store.get(name)).toBeNull();
    await store.delete(name);
  });
  it("refuses a name containing ..", async () => {
    const store = fileSecretStore(await mkdtemp(join(tmpdir(), "gmail-")));
    await expect(store.put("/a/../b", "x")).rejects.toThrow();
  });
  it("reads the Google client", async () => {
    const store = fileSecretStore(await mkdtemp(join(tmpdir(), "gmail-")));
    expect(await readGoogleClient(store)).toBeNull();
    await store.put(
      GOOGLE_CLIENT_PARAMETER,
      JSON.stringify({ clientId: "i", clientSecret: "s" }),
    );
    expect(await readGoogleClient(store)).toEqual({
      clientId: "i",
      clientSecret: "s",
    });
  });
});

describe("readGoogleClient errors", () => {
  it("never put the stored value in an error", async () => {
    const store = fileSecretStore(await mkdtemp(join(tmpdir(), "gmail-")));
    await store.put(GOOGLE_CLIENT_PARAMETER, "GOCSPX-supersecret");
    const error = await readGoogleClient(store).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain("GOCSPX");
    await store.put(
      GOOGLE_CLIENT_PARAMETER,
      JSON.stringify({ clientId: "GOCSPX-x" }),
    );
    const shape = await readGoogleClient(store).catch((e: Error) => e);
    expect((shape as Error).message).not.toContain("GOCSPX");
  });
});

describe("ssmSecretStore", () => {
  const ssm = mockClient(SSMClient);
  beforeEach(() => ssm.reset());
  const denied = () =>
    Object.assign(new Error("denied"), { name: "AccessDeniedException" });

  it("puts a SecureString with overwrite", async () => {
    ssm.on(PutParameterCommand).resolves({});
    await ssmSecretStore(new SSMClient({})).put("/n", "v");
    expect(
      ssm.commandCalls(PutParameterCommand)[0]?.args[0].input,
    ).toMatchObject({
      Name: "/n",
      Value: "v",
      Type: "SecureString",
      Tier: "Standard",
      Overwrite: true,
    });
  });
  it("reads a missing parameter as null and deletes a missing one quietly", async () => {
    const missing = Object.assign(new Error("x"), {
      name: "ParameterNotFound",
    });
    ssm.on(GetParameterCommand).rejects(missing);
    ssm.on(DeleteParameterCommand).rejects(missing);
    const store = ssmSecretStore(new SSMClient({}));
    expect(await store.get("/n")).toBeNull();
    await expect(store.delete("/n")).resolves.toBeUndefined();
  });
  it("reads a value", async () => {
    ssm.on(GetParameterCommand).resolves({ Parameter: { Value: "v" } });
    expect(await ssmSecretStore(new SSMClient({})).get("/n")).toBe("v");
  });
  it("rethrows any other error from get and delete", async () => {
    ssm.on(GetParameterCommand).rejects(denied());
    ssm.on(DeleteParameterCommand).rejects(denied());
    const store = ssmSecretStore(new SSMClient({}));
    await expect(store.get("/n")).rejects.toThrow("denied");
    await expect(store.delete("/n")).rejects.toThrow("denied");
  });
});
