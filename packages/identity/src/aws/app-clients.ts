import { randomBytes, randomUUID } from "node:crypto";
import {
  CognitoIdentityProviderClient,
  CreateManagedLoginBrandingCommand,
  CreateUserPoolClientCommand,
  DeleteUserPoolClientCommand,
} from "@aws-sdk/client-cognito-identity-provider";

/** The one scope a registered app is granted, from the `MapleIdentity` resource server. */
export const APP_OAUTH_SCOPE = "maple/api";

/** A Cognito app client for each registered app. The secret is returned once: never store, log or put it in an error. */
export interface AppClientStore {
  create(input: { name: string; redirectUrls: string[] }): Promise<{ clientId: string; clientSecret: string }>;
  /** Fine when it is already gone. */
  delete(clientId: string): Promise<void>;
}

/** Cognito's `ClientName` allows only these characters. The real name lives in our row. */
const clientName = (name: string) => name.replace(/[^\w\s+=,.@-]/g, "-");

/** The MapleIdentity user pool. */
export function cognitoAppClientStore(options: { userPoolId: string; region?: string }): AppClientStore {
  const UserPoolId = options.userPoolId;
  const cognito = new CognitoIdentityProviderClient(options.region ? { region: options.region } : {});

  const remove = async (clientId: string) => {
    try {
      await cognito.send(new DeleteUserPoolClientCommand({ UserPoolId, ClientId: clientId }));
    } catch (error) {
      // Cognito removes the client's branding with it.
      if (!(error instanceof Error && error.name === "ResourceNotFoundException")) throw error;
    }
  };

  /** Delete a client that must not survive a failed create. The failure being reported matters more than this one. */
  const discard = (clientId: string) => remove(clientId).catch(() => undefined);

  return {
    create: async ({ name, redirectUrls }) => {
      const result = await cognito.send(
        new CreateUserPoolClientCommand({
          UserPoolId,
          ClientName: clientName(name),
          GenerateSecret: true,
          AllowedOAuthFlowsUserPoolClient: true,
          AllowedOAuthFlows: ["code"],
          AllowedOAuthScopes: [APP_OAUTH_SCOPE],
          CallbackURLs: redirectUrls,
          SupportedIdentityProviders: ["COGNITO"],
          // Without this, Cognito's default also allows password sign-in.
          ExplicitAuthFlows: ["ALLOW_REFRESH_TOKEN_AUTH"],
          AccessTokenValidity: 1,
          RefreshTokenValidity: 365,
          TokenValidityUnits: { AccessToken: "hours", RefreshToken: "days" },
          EnableTokenRevocation: true,
          PreventUserExistenceErrors: "ENABLED",
        }),
      );
      const clientId = result.UserPoolClient?.ClientId;
      const clientSecret = result.UserPoolClient?.ClientSecret;
      if (!clientId || !clientSecret) {
        if (clientId) await discard(clientId);
        throw new Error("Cognito returned no client id or secret");
      }
      try {
        // Cognito's sign-in page doesn't work for a client without a managed login style.
        await cognito.send(new CreateManagedLoginBrandingCommand({ UserPoolId, ClientId: clientId, UseCognitoProvidedValues: true }));
      } catch (error) {
        await discard(clientId);
        throw error;
      }
      return { clientId, clientSecret };
    },
    delete: remove,
  };
}

/** For tests and local development. Its clients grant nothing, and it checks neither names nor redirect URLs as Cognito does. */
export function memoryAppClientStore(): AppClientStore & { clientIds(): string[] } {
  const clients = new Set<string>();
  return {
    create: async () => {
      const clientId = randomUUID();
      clients.add(clientId);
      return { clientId, clientSecret: randomBytes(24).toString("base64url") };
    },
    delete: async (clientId) => void clients.delete(clientId),
    clientIds: () => [...clients],
  };
}
