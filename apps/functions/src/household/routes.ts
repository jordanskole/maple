import { findHousehold, setHouseholdTimeZone, type PrismaClient } from "@maple/prisma";
import { PERMISSIONS, SetHouseholdTimeZoneRequestSchema, type HouseholdResponse } from "@maple/schema";
import type { ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import { ApiError } from "../shared/errors.js";

export type HouseholdDeps = { prisma: PrismaClient };

async function callersHousehold(prisma: PrismaClient, householdId: string): Promise<HouseholdResponse> {
  const household = await findHousehold(prisma, householdId);
  // The caller was just read from their household, so this means it went away meanwhile.
  if (!household) throw new ApiError("NOT_FOUND", "There is no such household.");
  return household;
}

/** The caller's household: anyone in it reads it, and setting its zone takes the household settings permission. */
export const HOUSEHOLD_ROUTES: ApiRoute<HouseholdDeps>[] = [
  {
    method: "GET",
    path: "/v1/household",
    guard: "signed-in",
    apps: true, // for the time zone
    handler: async (c, deps) => c.json(await callersHousehold(deps.prisma, c.get("caller").householdId)),
  },
  {
    method: "PATCH",
    path: "/v1/household",
    guard: [PERMISSIONS.UPDATE_HOUSEHOLD_HOUSEHOLD],
    handler: async (c, deps) => {
      const { timeZone } = await readBody(c, SetHouseholdTimeZoneRequestSchema);
      return c.json(await setHouseholdTimeZone(deps.prisma, c.get("caller").householdId, timeZone));
    },
  },
];
