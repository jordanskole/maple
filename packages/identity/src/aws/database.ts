import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createPrismaClient, Prisma, type PrismaClient } from "@maple/prisma";
import { COGNITO_PROVIDER } from "./claims.js";
import { hasAccount, type LinkStore } from "./accounts.js";

/** Load once per container; forget a failure so the next invocation tries again. */
function cacheUntilRejected<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () => {
    cached ??= load().catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
    return cached;
  };
}

/** The database from `DATABASE_URL`, or from the SSM parameter named by `DATABASE_URL_PARAMETER`. */
export const loadPrisma = cacheUntilRejected(async (): Promise<PrismaClient> => {
  const direct = process.env.DATABASE_URL;
  if (direct) return createPrismaClient(direct);
  const name = process.env.DATABASE_URL_PARAMETER;
  if (!name) throw new Error("DATABASE_URL_PARAMETER is not set");
  const result = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  const value = result.Parameter?.Value;
  if (!value) throw new Error(`Parameter ${name} has no value`);
  return createPrismaClient(value);
});

/** IdentityLink rows, for the Cognito provider. */
export function prismaLinkStore(prisma: PrismaClient): LinkStore {
  const findLinkByMember = (memberId: string) =>
    prisma.identityLink.findUnique({
      where: { provider_memberId: { provider: COGNITO_PROVIDER, memberId } },
      select: { providerUserId: true },
    });

  return {
    findLink: (sub) =>
      prisma.identityLink.findUnique({
        where: { provider_providerUserId: { provider: COGNITO_PROVIDER, providerUserId: sub } },
        select: { memberId: true },
      }),
    findLinkByMember,
    linksForMembers: async (memberIds) => {
      const rows = await prisma.identityLink.findMany({
        where: { provider: COGNITO_PROVIDER, memberId: { in: [...memberIds] } },
        select: { memberId: true, providerUserId: true },
      });
      return new Map(rows.map((r) => [r.memberId, r.providerUserId]));
    },
    createLink: async (sub, memberId) => {
      try {
        await prisma.identityLink.create({ data: { provider: COGNITO_PROVIDER, providerUserId: sub, memberId } });
      } catch (error) {
        // Two constraints can refuse this: the member has a link, or the sub does. Only the first is has-account.
        const isDuplicate = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
        if (isDuplicate && (await findLinkByMember(memberId))) throw hasAccount();
        throw error;
      }
    },
  };
}
