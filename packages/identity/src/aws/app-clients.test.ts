import {
  CognitoIdentityProviderClient,
  CreateManagedLoginBrandingCommand,
  CreateUserPoolClientCommand,
  DeleteUserPoolClientCommand,
  ResourceNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { APP_OAUTH_SCOPE, cognitoAppClientStore, memoryAppClientStore } from "./app-clients.js";

const cognito = mockClient(CognitoIdentityProviderClient);
const store = () => cognitoAppClientStore({ userPoolId: "us-east-2_test", region: "us-east-2" });
const SECRET = "s3cret-value-never-shown";

function created() {
  cognito.on(CreateUserPoolClientCommand).resolves({ UserPoolClient: { ClientId: "client-1", ClientSecret: SECRET } });
  cognito.on(CreateManagedLoginBrandingCommand).resolves({});
  cognito.on(DeleteUserPoolClientCommand).resolves({});
}

beforeEach(() => cognito.reset());

describe("cognitoAppClientStore.create", () => {
  it("creates a code-grant client with one scope, no sign-in flow but refresh, and returns the secret", async () => {
    created();
    const result = await store().create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] });

    expect(result).toEqual({ clientId: "client-1", clientSecret: SECRET });
    expect(APP_OAUTH_SCOPE).toBe("maple/api");
    expect(cognito.commandCalls(CreateUserPoolClientCommand)[0]?.args[0].input).toEqual({
      UserPoolId: "us-east-2_test",
      ClientName: "Hearth",
      GenerateSecret: true,
      AllowedOAuthFlowsUserPoolClient: true,
      AllowedOAuthFlows: ["code"],
      AllowedOAuthScopes: ["maple/api"],
      CallbackURLs: ["http://localhost:8976/cb"],
      SupportedIdentityProviders: ["COGNITO"],
      ExplicitAuthFlows: ["ALLOW_REFRESH_TOKEN_AUTH"],
      AccessTokenValidity: 1,
      RefreshTokenValidity: 365,
      TokenValidityUnits: { AccessToken: "hours", RefreshToken: "days" },
      EnableTokenRevocation: true,
      PreventUserExistenceErrors: "ENABLED",
    });
  });

  it("gives the new client Cognito's own managed login style", async () => {
    created();
    await store().create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] });
    expect(cognito.commandCalls(CreateManagedLoginBrandingCommand)[0]?.args[0].input).toEqual({
      UserPoolId: "us-east-2_test",
      ClientId: "client-1",
      UseCognitoProvidedValues: true,
    });
  });

  it("replaces characters Cognito refuses in the client name", async () => {
    created();
    await store().create({ name: "Jo's app!", redirectUrls: ["http://localhost:8976/cb"] });
    expect(cognito.commandCalls(CreateUserPoolClientCommand)[0]?.args[0].input.ClientName).toBe("Jo-s app-");
  });

  it("deletes the new client and rethrows when branding fails, without the secret", async () => {
    created();
    cognito.on(CreateManagedLoginBrandingCommand).rejects(new Error("branding broke"));
    const failure = await store()
      .create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] })
      .catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(JSON.stringify(failure) + (failure as Error).message + String((failure as Error).cause ?? "")).not.toContain(SECRET);
    expect((failure as Error).message).toBe("branding broke");
    expect(cognito.commandCalls(DeleteUserPoolClientCommand)[0]?.args[0].input).toEqual({
      UserPoolId: "us-east-2_test",
      ClientId: "client-1",
    });
  });

  it("surfaces the branding failure when the clean-up delete fails too", async () => {
    created();
    cognito.on(CreateManagedLoginBrandingCommand).rejects(new Error("branding broke"));
    cognito.on(DeleteUserPoolClientCommand).rejects(new Error("delete broke"));
    await expect(store().create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] })).rejects.toThrow("branding broke");
  });

  it("is an error, not a half-made client, when Cognito returns no client id or secret", async () => {
    cognito.on(CreateUserPoolClientCommand).resolves({ UserPoolClient: { ClientId: "client-1" } });
    cognito.on(DeleteUserPoolClientCommand).resolves({});
    await expect(store().create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] })).rejects.toThrow(
      "Cognito returned no client id or secret",
    );
    expect(cognito.commandCalls(DeleteUserPoolClientCommand).map((call) => call.args[0].input)).toEqual([
      { UserPoolId: "us-east-2_test", ClientId: "client-1" },
    ]);
    cognito.on(CreateUserPoolClientCommand).resolves({ UserPoolClient: { ClientSecret: SECRET } });
    const failure = await store()
      .create({ name: "Hearth", redirectUrls: ["http://localhost:8976/cb"] })
      .catch((error: Error) => error);
    expect((failure as Error).message).not.toContain(SECRET);
    expect(cognito.commandCalls(CreateManagedLoginBrandingCommand)).toHaveLength(0);
  });
});

describe("cognitoAppClientStore.delete", () => {
  it("deletes the client", async () => {
    cognito.on(DeleteUserPoolClientCommand).resolves({});
    await store().delete("client-1");
    expect(cognito.commandCalls(DeleteUserPoolClientCommand)[0]?.args[0].input).toEqual({
      UserPoolId: "us-east-2_test",
      ClientId: "client-1",
    });
  });

  it("is fine when the client is already gone", async () => {
    cognito.on(DeleteUserPoolClientCommand).rejects(new ResourceNotFoundException({ message: "gone", $metadata: {} }));
    await expect(store().delete("client-1")).resolves.toBeUndefined();
  });

  it("swallows nothing else", async () => {
    cognito.on(DeleteUserPoolClientCommand).rejects(new Error("throttled"));
    await expect(store().delete("client-1")).rejects.toThrow("throttled");
  });
});

describe("memoryAppClientStore", () => {
  it("makes distinct clients with secrets, and forgets a deleted one", async () => {
    const memory = memoryAppClientStore();
    const a = await memory.create({ name: "A", redirectUrls: ["http://localhost/cb"] });
    const b = await memory.create({ name: "B", redirectUrls: ["http://localhost/cb"] });
    expect(a.clientId).not.toBe(b.clientId);
    expect(a.clientSecret).not.toBe("");
    expect(memory.clientIds()).toEqual([a.clientId, b.clientId]);
    await memory.delete(a.clientId);
    await memory.delete(a.clientId);
    expect(memory.clientIds()).toEqual([b.clientId]);
  });
});
