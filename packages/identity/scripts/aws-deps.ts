import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createMember, createPrismaClient, ensureFamilyRoom, ensureStarterRoles, findMember } from "@maple/prisma";
import { cognitoAccountStore, generatePassword } from "../src/aws/cognito-accounts.js";
import { prismaLinkStore } from "../src/aws/database.js";
import type { Accounts, MemberDeps } from "../src/aws/accounts.js";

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

async function findUserPoolId(): Promise<string> {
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

/** Real dependencies: the MapleIdentity user pool and the Neon database the trigger reads. Prints no secret. */
export async function awsAccountDeps(): Promise<{ accounts: Accounts; members: MemberDeps; close(): Promise<void> }> {
  if (!process.env.AWS_PROFILE) throw new Error("Set AWS_PROFILE (the project's profile; see CLAUDE.local.md)");
  const userPoolId = await findUserPoolId();
  const prisma = createPrismaClient(await databaseUrl());

  return {
    accounts: {
      store: cognitoAccountStore({ userPoolId, region: REGION }),
      links: prismaLinkStore(prisma),
      generatePassword,
    },
    members: {
      isRemoved: async (householdId, displayName) =>
        (await prisma.member.count({ where: { householdId, displayName, removedAt: { not: null } } })) > 0,
      roleExists: async (householdId, name) => (await prisma.role.count({ where: { householdId, name } })) > 0,
      findOrCreateHousehold: async (choice) => {
        if ("householdId" in choice) {
          const found = await prisma.household.findUnique({ where: { id: choice.householdId } });
          if (!found) throw new Error(`There is no household ${choice.householdId}`);
          return found.id;
        }
        return prisma.$transaction(async (tx) => {
          const created = await tx.household.create({ data: { name: choice.newHousehold, timeZone: choice.timeZone } });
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
          // A rerun after a failure on the create path still ends with a room.
          await ensureFamilyRoom(prisma, householdId);
          return found.id;
        }
        const created = await createMember(prisma, { householdId, displayName, roleIds: [role.id] });
        // Does nothing once the household has any room, so a later person presses Join.
        await ensureFamilyRoom(prisma, householdId);
        return created.id;
      },
    },
    close: () => prisma.$disconnect(),
  };
}
