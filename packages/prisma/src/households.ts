import { storedTimeZone, TimeZoneSchema, type CalendarMember, type CalendarPerson, type HouseholdResponse } from "@maple/schema";
import type { PrismaClient } from "./generated/client.js";

/** The household as the API answers it: the shapes come from `@maple/schema`, so a field added there reaches here. */
export type HouseholdSettings = HouseholdResponse;

/**
 * The household, with its zone read through `storedTimeZone`: null when it has none yet, or
 * when the stored one is a zone this runtime doesn't know (logged by id), so it is chosen again.
 */
export async function findHousehold(prisma: PrismaClient, id: string): Promise<HouseholdSettings | null> {
  const household = await prisma.household.findUnique({ where: { id }, select: { id: true, name: true, timeZone: true } });
  if (!household) return null;
  const timeZone = storedTimeZone(household.timeZone);
  if (timeZone === null && household.timeZone !== null)
    console.warn(`Household ${id} has a stored time zone this runtime doesn't know`);
  return { id: household.id, name: household.name, timeZone };
}

/**
 * Sets the household's zone. Throws the `ZodError` for a zone that isn't one, writing nothing, and Prisma's
 * not-found error (P2025) for an unknown household, unlike `findHousehold`. The caller checks permissions and
 * passes the signed-in member's own household.
 */
export async function setHouseholdTimeZone(
  prisma: PrismaClient,
  id: string,
  timeZone: string,
): Promise<HouseholdSettings & { timeZone: string }> {
  const zone = TimeZoneSchema.parse(timeZone);
  const household = await prisma.household.update({ where: { id }, data: { timeZone: zone }, select: { id: true, name: true } });
  return { ...household, timeZone: zone };
}

// A fixed locale, so the order is the same on a laptop and on Lambda.
const byName = (a: { displayName: string }, b: { displayName: string }) => a.displayName.localeCompare(b.displayName, "en");

/** The household's members among `ids`, removed ones marked, by name. Ids from elsewhere are left out. */
export async function calendarMembers(
  prisma: PrismaClient,
  householdId: string,
  ids: readonly string[],
): Promise<CalendarMember[]> {
  if (ids.length === 0) return [];
  const members = await prisma.member.findMany({
    where: { householdId, id: { in: [...ids] } },
    select: { id: true, displayName: true, removedAt: true },
  });
  return members.map((m) => ({ id: m.id, displayName: m.displayName, removed: m.removedAt !== null })).sort(byName);
}

/** The household's current members, by name: who a new appointment can be about. */
export async function currentMembers(prisma: PrismaClient, householdId: string): Promise<CalendarPerson[]> {
  const members = await prisma.member.findMany({ where: { householdId, removedAt: null }, select: { id: true, displayName: true } });
  // Mapped, not returned as rows, so a column added to the select can't reach the API's answer.
  return members.map(({ id, displayName }) => ({ id, displayName })).sort(byName);
}
