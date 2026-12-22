import type { SecretStore } from "@maple/gmail";

/** For tests: a Map standing in for Parameter Store. Set `failing.put` or `failing.delete` to make those calls fail. */
export function memorySecrets() {
  const values = new Map<string, string>();
  const failing = { put: false, delete: false };
  const store: SecretStore = {
    get: async (name) => values.get(name) ?? null,
    put: async (name, value) => {
      if (failing.put) throw new Error("Parameter Store is unavailable");
      values.set(name, value);
    },
    delete: async (name) => {
      if (failing.delete) throw new Error("Parameter Store is unavailable");
      values.delete(name);
    },
  };
  return { store, values, failing };
}
