import { z } from "zod";
import { EVENT_TYPE_PATTERN } from "./events.js";

/** An event as stored for the runner to read: one JSON object per event. */
export const StoredEventSchema = z.object({
  id: z.uuid(),
  type: z.string().regex(EVENT_TYPE_PATTERN, "Event type must be Product.Subject.Verb"),
  householdId: z.uuid(),
  occurredAt: z.iso.datetime(),
  payload: z.unknown(),
});

export type StoredEvent = z.infer<typeof StoredEventSchema>;

/** Where one automation run stands. */
export const AutomationInstanceStatusSchema = z.enum(["running", "done", "failed"]);

export type AutomationInstanceStatus = z.infer<typeof AutomationInstanceStatusSchema>;
