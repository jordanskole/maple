import { randomBytes, randomUUID } from "node:crypto";
import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import { emailTaken, usernameTaken, type AccountStore, type CognitoUser } from "./accounts.js";

function toUser(user: UserType | undefined): CognitoUser | null {
  const attribute = (name: string) => user?.Attributes?.find((a) => a.Name === name)?.Value;
  const sub = attribute("sub");
  return user?.Username && sub ? { username: user.Username, sub, preferredUsername: attribute("preferred_username") ?? null } : null;
}

/** A random password that meets Cognito's default policy: upper, lower, digit and symbol. */
export const generatePassword = () => `${randomBytes(12).toString("base64url")}-Aa1`;

/** The MapleIdentity user pool. Never logs or returns a password. */
export function cognitoAccountStore(options: { userPoolId: string; region?: string }): AccountStore {
  const UserPoolId = options.userPoolId;
  const cognito = new CognitoIdentityProviderClient(options.region ? { region: options.region } : {});
  const findBy = async (attribute: string, value: string) => {
    const result = await cognito.send(
      new ListUsersCommand({ UserPoolId, Filter: `${attribute} = ${JSON.stringify(value)}`, Limit: 2 }),
    );
    return toUser(result.Users?.[0]);
  };

  return {
    findByPreferredUsername: (username) => findBy("preferred_username", username),
    findByEmail: (email) => findBy("email", email),
    findBySub: (sub) => findBy("sub", sub),
    list: async () => {
      const users: CognitoUser[] = [];
      let PaginationToken: string | undefined;
      do {
        const page = await cognito.send(new ListUsersCommand({ UserPoolId, PaginationToken }));
        for (const user of page.Users ?? []) {
          const mapped = toUser(user);
          if (mapped) users.push(mapped);
        }
        PaginationToken = page.PaginationToken;
      } while (PaginationToken);
      return users;
    },
    createUser: async ({ email }) => {
      try {
        const result = await cognito.send(
          new AdminCreateUserCommand({
            UserPoolId,
            Username: randomUUID(),
            MessageAction: "SUPPRESS",
            UserAttributes: email
              ? [
                  { Name: "email", Value: email },
                  { Name: "email_verified", Value: "true" },
                ]
              : [],
          }),
        );
        const user = toUser(result.User);
        if (!user) throw new Error("Cognito returned no user");
        return user;
      } catch (error) {
        // The username is a fresh UUID, so a clash can only be the email, which is a sign-in alias.
        if (error instanceof Error && error.name === "UsernameExistsException") throw emailTaken();
        throw error;
      }
    },
    setPermanentPassword: async (username, password) => {
      await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId, Username: username, Password: password, Permanent: true }));
    },
    setAttributes: async (username, attributes) => {
      try {
        await cognito.send(
          new AdminUpdateUserAttributesCommand({
            UserPoolId,
            Username: username,
            UserAttributes: Object.entries(attributes).map(([Name, Value]) => ({ Name, Value })),
          }),
        );
      } catch (error) {
        // Someone took the email or username between the check and the write. Callers set one alias at a time.
        if (error instanceof Error && error.name === "AliasExistsException") {
          throw "email" in attributes && !("preferred_username" in attributes) ? emailTaken() : usernameTaken();
        }
        throw error;
      }
    },
    disable: async (username) => void (await cognito.send(new AdminDisableUserCommand({ UserPoolId, Username: username }))),
    enable: async (username) => void (await cognito.send(new AdminEnableUserCommand({ UserPoolId, Username: username }))),
    signOutEverywhere: async (username) =>
      void (await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId, Username: username }))),
  };
}
