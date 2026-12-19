import { createCognitoProviderFromEnv, DevIdentityProvider, resolveProviderKind, type IdentityProvider, type ProviderKind } from "@maple/identity";

let provider: IdentityProvider | null = null;

/**
 * Which provider VITE_IDENTITY_PROVIDER names: `dev` (the placeholder-member
 * picker; the default in development only) or `cognito` (real sign-in; see apps/web/.env.example).
 * A production build without it throws rather than ship the picker.
 */
export function getProviderKind(): ProviderKind {
  return resolveProviderKind(import.meta.env.VITE_IDENTITY_PROVIDER, import.meta.env.PROD);
}

/** The app's one identity provider. Browser only. */
export function getIdentityProvider(): IdentityProvider {
  provider ??=
    getProviderKind() === "cognito"
      ? createCognitoProviderFromEnv(import.meta.env)
      : new DevIdentityProvider({ storage: window.localStorage });
  return provider;
}

/** Where Cognito's own pages are, for handing an app's request over, or null with the dev picker, which has none. */
export function getCognitoDomain(): string | null {
  if (getProviderKind() === "dev") return null;
  const domain = import.meta.env.VITE_COGNITO_DOMAIN;
  if (!domain) throw new Error("VITE_COGNITO_DOMAIN is not set");
  return domain;
}
