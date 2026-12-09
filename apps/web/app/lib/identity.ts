import { createCognitoProviderFromEnv, DevIdentityProvider, type IdentityProvider } from "@maple/identity";

let provider: IdentityProvider | null = null;

/**
 * The app's identity provider, chosen by VITE_IDENTITY_PROVIDER: `dev` (the default,
 * the placeholder-member picker) or `cognito` (real sign-in; see apps/web/.env.example).
 */
export function getIdentityProvider(): IdentityProvider {
  provider ??= createProvider(import.meta.env.VITE_IDENTITY_PROVIDER);
  return provider;
}

function createProvider(kind: string | undefined): IdentityProvider {
  if (!kind || kind === "dev") return new DevIdentityProvider({ storage: window.localStorage });
  if (kind === "cognito") return createCognitoProviderFromEnv(import.meta.env);
  throw new Error(`VITE_IDENTITY_PROVIDER must be dev or cognito, not ${kind}`);
}
