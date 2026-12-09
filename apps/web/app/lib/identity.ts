import { createCognitoProviderFromEnv, DevIdentityProvider, resolveProviderKind, type IdentityProvider } from "@maple/identity";

let provider: IdentityProvider | null = null;

/**
 * The app's identity provider, chosen by VITE_IDENTITY_PROVIDER: `dev` (the placeholder-member
 * picker; the default in development only) or `cognito` (real sign-in; see apps/web/.env.example).
 * A production build without it throws rather than ship the picker.
 */
export function getIdentityProvider(): IdentityProvider {
  provider ??=
    resolveProviderKind(import.meta.env.VITE_IDENTITY_PROVIDER, import.meta.env.PROD) === "cognito"
      ? createCognitoProviderFromEnv(import.meta.env)
      : new DevIdentityProvider({ storage: window.localStorage });
  return provider;
}
