import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { calendarMembers, currentMembers, findHousehold, setHouseholdTimeZone } from "./households.js";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";

describe.skipIf(!process.env.DATABASE_URL)("households (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  async function newHousehold(timeZone: string | null = "America/Detroit") {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const kidRole = (await prisma.role.findFirstOrThrow({ where: { householdId: household.id, name: "kid" } })).id;
    const person = async (displayName: string) =>
      (await createMember(prisma, { householdId: household.id, displayName, roleIds: [kidRole] })).id;
    return { ...household, person };
  }

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.room.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("reads a household with no zone as null", async () => {
    const h = await newHousehold(null);
    expect(await findHousehold(prisma, h.id)).toEqual({ id: h.id, name: h.name, timeZone: null });
  });

  it("reads an unknown stored zone as null and logs only the id", async () => {
    const h = await newHousehold();
    await prisma.$executeRaw`UPDATE "Household" SET "timeZone" = 'Mars/Olympus' WHERE "id" = ${h.id}::uuid`;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect((await findHousehold(prisma, h.id))?.timeZone).toBeNull();
      const logged = warn.mock.calls.map((call) => call.join(" ")).join("\n");
      expect(logged).toContain(h.id);
      expect(logged).not.toContain(h.name);
    } finally {
      warn.mockRestore();
    }
  });

  it("says null for no such household", async () => expect(await findHousehold(prisma, randomUUID())).toBeNull());

  it("sets a zone and reads it back", async () => {
    const h = await newHousehold(null);
    expect(await setHouseholdTimeZone(prisma, h.id, "America/Chicago")).toEqual({ id: h.id, name: h.name, timeZone: "America/Chicago" });
    expect((await findHousehold(prisma, h.id))?.timeZone).toBe("America/Chicago");
  });

  it("refuses setting an unknown zone, writing nothing", async () => {
    const h = await newHousehold();
    await expect(setHouseholdTimeZone(prisma, h.id, "Mars/Olympus")).rejects.toMatchObject({ name: "ZodError" });
    expect((await findHousehold(prisma, h.id))?.timeZone).toBe("America/Detroit");
  });

  it("names members, marking the removed", async () => {
    const h = await newHousehold();
    const kidB = await h.person("Kid B");
    const kidA = await h.person("Kid A");
    await prisma.member.update({ where: { id: kidB }, data: { removedAt: new Date() } });
    expect(await calendarMembers(prisma, h.id, [kidB, kidA])).toEqual([
      { id: kidA, displayName: "Kid A", removed: false },
      { id: kidB, displayName: "Kid B", removed: true },
    ]);
  });

  it("lists only current members for the picker", async () => {
    const h = await newHousehold();
    const kidB = await h.person("Kid B");
    const kidA = await h.person("Kid A");
    const gone = await h.person("Kid C");
    await prisma.member.update({ where: { id: gone }, data: { removedAt: new Date() } });
    expect(await currentMembers(prisma, h.id)).toEqual([
      { id: kidA, displayName: "Kid A" },
      { id: kidB, displayName: "Kid B" },
    ]);
  });

  it("never names a member of another household", async () => {
    const h = await newHousehold();
    const other = await newHousehold();
    const mine = await h.person("Kid A");
    const theirs = await other.person("Kid A");
    expect((await calendarMembers(prisma, h.id, [mine, theirs])).map((m) => m.id)).toEqual([mine]);
  });
});
