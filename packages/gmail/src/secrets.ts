import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  DeleteParameterCommand,
  GetParameterCommand,
  PutParameterCommand,
  type SSMClient,
} from "@aws-sdk/client-ssm";
import { z } from "zod";
import type { GoogleClient } from "./google.js";

export interface SecretStore {
  get(name: string): Promise<string | null>;
  put(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

export const GOOGLE_CLIENT_PARAMETER = "/maple/google/oauth-client";

export function mailboxTokenName(memberId: string, mailboxId: string): string {
  return `/maple/members/${memberId}/gmail/${mailboxId}`;
}

const GoogleClientJson = z.object({
  clientId: z.string(),
  clientSecret: z.string(),
});

function parseGoogleClient(raw: string): GoogleClient {
  const parsed = (() => {
    try {
      return GoogleClientJson.safeParse(JSON.parse(raw));
    } catch {
      return null;
    }
  })();
  if (parsed === null)
    throw new Error("The Google client parameter isn't valid JSON");
  if (!parsed.success)
    throw new Error("The Google client parameter has an unexpected shape");
  return parsed.data;
}

export async function readGoogleClient(
  store: SecretStore,
): Promise<GoogleClient | null> {
  const raw = await store.get(GOOGLE_CLIENT_PARAMETER);
  return raw === null ? null : parseGoogleClient(raw);
}

function isNotFound(error: Error | { name?: string }): boolean {
  return error.name === "ParameterNotFound";
}

export function ssmSecretStore(ssm: SSMClient): SecretStore {
  return {
    async get(name) {
      try {
        const reply = await ssm.send(
          new GetParameterCommand({ Name: name, WithDecryption: true }),
        );
        return reply.Parameter?.Value ?? null;
      } catch (error: unknown) {
        if (error instanceof Error && isNotFound(error)) return null;
        throw error;
      }
    },
    async put(name, value) {
      await ssm.send(
        new PutParameterCommand({
          Name: name,
          Value: value,
          Type: "SecureString",
          Tier: "Standard",
          Overwrite: true,
        }),
      );
    },
    async delete(name) {
      try {
        await ssm.send(new DeleteParameterCommand({ Name: name }));
      } catch (error: unknown) {
        if (error instanceof Error && isNotFound(error)) return;
        throw error;
      }
    },
  };
}

export function fileSecretStore(dir: string): SecretStore {
  const root = resolve(dir);
  function pathFor(name: string): string {
    if (name.includes("..")) throw new Error("Secret name is not allowed");
    const path = resolve(join(root, name));
    if (!path.startsWith(root + sep))
      throw new Error("Secret name is not allowed");
    return path;
  }
  return {
    async get(name) {
      try {
        return await readFile(pathFor(name), "utf8");
      } catch (error: unknown) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        )
          return null;
        throw error;
      }
    },
    async put(name, value) {
      const path = pathFor(name);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, value, { mode: 0o600 });
      await chmod(path, 0o600);
    },
    async delete(name) {
      await rm(pathFor(name), { force: true });
    },
  };
}
