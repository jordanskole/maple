import { createApiClient, resolveApiUrl, type ApiClient, type IdentityProvider } from "@maple/identity";
import { getIdentityProvider, getProviderKind } from "./identity";

let client: ApiClient | null = null;

/** The signed-in session's API client. Only valid under a signed-in SessionProvider. */
export function getApiClient(): ApiClient {
  if (client === null) throw new Error("getApiClient needs a signed-in session");
  return client;
}

/** The identity provider and the API, for SessionProvider, which opens a new client for each session. */
export function connect(): { provider: IdentityProvider; openApi(onUnauthenticated: () => void): ApiClient } {
  const provider = getIdentityProvider();
  const baseUrl = resolveApiUrl(import.meta.env.VITE_API_URL, { kind: getProviderKind(), production: import.meta.env.PROD });
  return {
    provider,
    openApi: (onUnauthenticated) =>
      (client = createApiClient({ baseUrl, authHeaders: () => provider.authHeaders(), onUnauthenticated })),
  };
}
