import { z } from "zod";
import { TimeZoneSchema } from "../calendar/time-zone.js";

/**
 * The caller's household. `timeZone` is null when it has none yet, or when the stored one is
 * a zone this runtime doesn't know (`storedTimeZone`): either way it must be chosen again.
 */
// Written out, not derived from `HouseholdSchema`: that checks what is written, and a read shape never refuses what was stored.
export const HouseholdResponseSchema = z.object({ id: z.uuid(), name: z.string(), timeZone: z.string().nullable() });
export type HouseholdResponse = z.infer<typeof HouseholdResponseSchema>;

/** `PATCH /v1/household`: set the household's time zone. */
export const SetHouseholdTimeZoneRequestSchema = z.object({ timeZone: TimeZoneSchema });
export type SetHouseholdTimeZoneRequest = z.infer<typeof SetHouseholdTimeZoneRequestSchema>;
