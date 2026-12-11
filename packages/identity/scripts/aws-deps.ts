import { randomBytes, randomUUID } from "node:crypto";
import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createMember, createPrismaClient, ensureStarterRoles, findMember } from "@maple/prisma";
import { COGNITO_PROVIDER } from "../src/aws/claims.js";
import type { AccountDeps, CognitoUser } from "./accounts.js";

const REGION = process.env.AWS_REGION ?? "us-east-2";
/** The parameter the sign-in trigger reads, so the scripts and the trigger see one database. */
const DATABASE_URL_PARAMETER = "/maple/runner/database-url";

export function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export function requireArg(name: string): string {
  const value = arg(name);
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

async function userPoolId(): Promise<string> {
  if (process.env.MAPLE_USER_POOL_ID) return process.env.MAPLE_USER_POOL_ID;
  const result = await new CloudFormationClient({ region: REGION }).send(new DescribeStacksCommand({ StackName: "MapleIdentity" }));
  const id = result.Stacks?.[0]?.Outputs?.find((o) => o.OutputKey === "UserPoolId")?.OutputValue;
  if (!id) throw new Error("Stack MapleIdentity has no output UserPoolId");
  return id;
}

async function databaseUrl(): Promise<string> {
  const result = await new SSMClient({ region: REGION }).send(
    new GetParameterCommand({ Name: DATABASE_URL_PARAMETER, WithDecryption: true }),
  );
  const value = result.Parameter?.Value;
  if (!value) throw new Error(`Parameter ${DATABASE_URL_PARAMETER} has no value`);
  return value;
}

function toUser(user: UserType | undefined): CognitoUser | null {
  const sub = user?.Attributes?.find((a) => a.Name === "sub")?.Value;
  return user?.Username && sub ? { username: user.Username, sub } : null;
}

/** Real dependencies: the MapleIdentity user pool and the Neon database the trigger reads. Prints no secret. */
export async function awsAccountDeps(): Promise<AccountDeps & { close(): Promise<void> }> {
  if (!process.env.AWS_PROFILE) throw new Error("Set AWS_PROFILE (the project's profile; see CLAUDE.local.md)");
  const pool = await userPoolId();
  const cognito = new CognitoIdentityProviderClient({ region: REGION });
  const prisma = createPrismaClient(await databaseUrl());
  const findBy = async (attribute: string, value: string) => {
    const result = await cognito.send(
      new ListUsersCommand({ UserPoolId: pool, Filter: `${attribute} = ${JSON.stringify(value)}`, Limit: 2 }),
    );
    return toUser(result.Users?.[0]);
  };

  return {
    findByPreferredUsername: (username) => findBy("preferred_username", username),
    findByEmail: (email) => findBy("email", email),
    createUser: async ({ email }) => {
      const result = await cognito.send(
        new AdminCreateUserCommand({
          UserPoolId: pool,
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
    },
    setPermanentPassword: async (username, password) => {
      await cognito.send(
        new AdminSetUserPasswordCommand({ UserPoolId: pool, Username: username, Password: password, Permanent: true }),
      );
    },
    setAttributes: async (username, attributes) => {
      await cognito.send(
        new AdminUpdateUserAttributesCommand({
          UserPoolId: pool,
          Username: username,
          UserAttributes: Object.entries(attributes).map(([Name, Value]) => ({ Name, Value })),
        }),
      );
    },
    roleExists: async (householdId, name) =>
      (await prisma.role.count({ where: { householdId, name } })) > 0,
    findOrCreateHousehold: async ({ householdId, newHousehold }) => {
      if (householdId) {
        const found = await prisma.household.findUnique({ where: { id: householdId } });
        if (!found) throw new Error(`There is no household ${householdId}`);
        return found.id;
      }
      return prisma.$transaction(async (tx) => {
        const created = await tx.household.create({ data: { name: newHousehold! } });
        await ensureStarterRoles(tx, created.id);
        return created.id;
      });
    },
    findOrCreateMember: async ({ householdId, displayName, roleName }) => {
      const role = await prisma.role.findUnique({ where: { householdId_name: { householdId, name: roleName } } });
      if (!role) throw new Error(`There is no role named ${roleName} in this household`);
      const found = await prisma.member.findUnique({ where: { householdId_displayName: { householdId, displayName } } });
      if (found) {
        const member = await findMember(prisma, found.id);
        if (!member?.roles.some((r) => r.id === role.id)) throw new Error(`${displayName} does not hold the role ${roleName}`);
        return found.id;
      }
      return (await createMember(prisma, { householdId, displayName, roleIds: [role.id] })).id;
    },
    findLink: (sub) =>
      prisma.identityLink.findUnique({
        where: { provider_providerUserId: { provider: COGNITO_PROVIDER, providerUserId: sub } },
        select: { memberId: true },
      }),
    findLinkByMember: (memberId) =>
      prisma.identityLink.findFirst({ where: { provider: COGNITO_PROVIDER, memberId }, select: { providerUserId: true } }),
    createLink: async (sub, memberId) => {
      await prisma.identityLink.create({ data: { provider: COGNITO_PROVIDER, providerUserId: sub, memberId } });
    },
    // Meets Cognito's default policy: upper, lower, digit and symbol.
    generatePassword: () => `${randomBytes(12).toString("base64url")}-Aa1`,
    close: () => prisma.$disconnect(),
  };
}
