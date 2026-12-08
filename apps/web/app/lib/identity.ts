import { DevIdentityProvider, type IdentityProvider } from "@maple/identity";

let provider: IdentityProvider | null = null;

/** The app's identity provider. Local development uses the dev stand-in. */
export function getIdentityProvider(): IdentityProvider {
  provider ??= new DevIdentityProvider({ storage: window.localStorage });
  return provider;
}
