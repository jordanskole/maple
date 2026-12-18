import { z } from "zod";
import { EVENT_TYPE_PATTERN } from "../automations/events.js";

/**
 * The one shape for every event, whether it triggers an automation or records a
 * run: a CloudEvent 1.0 (https://github.com/cloudevents/spec), as JSON. The last
 * six attributes before `data` are our extensions; the standard allows only
 * lowercase letters and digits in a name.
 */
export const CloudEventSchema = z.object({
  specversion: z.literal("1.0"),
  /** Unique across all our events, not only within `source`: runs are deduplicated on it. */
  id: z.string().min(1),
  /** The path of the thing it came from: `/households/<id>/automations/<id>`. */
  source: z.string().min(1),
  type: z.string().regex(EVENT_TYPE_PATTERN, "Event type must be Product.Subject.Verb"),
  subject: z.string().min(1).optional(),
  time: z.iso.datetime(),
  datacontenttype: z.literal("application/json"),
  /** Whose record it is (ADR 0004). Only the household's for now; `member:<id>` comes with the first record that needs it. */
  scope: z.literal("household"),
  householdid: z.uuid(),
  automationid: z.uuid().optional(),
  /** Order within `source`: a string that sorts, so numbers are zero-padded. */
  sequence: z.string().min(1).optional(),
  /** The chat room it happened in. */
  roomid: z.uuid().optional(),
  /** Who did it: a member, an agent or an automation. */
  principalid: z.uuid().optional(),
  data: z.unknown(),
});

export type CloudEvent = z.infer<typeof CloudEventSchema>;

export type CreateEventInput = Omit<CloudEvent, "specversion" | "datacontenttype" | "scope">;

/** Build an event, filling in the parts that are always the same. Throws if it is not valid. */
export function createEvent(input: CreateEventInput): CloudEvent {
  return CloudEventSchema.parse({ ...input, scope: "household", specversion: "1.0", datacontenttype: "application/json" });
}
