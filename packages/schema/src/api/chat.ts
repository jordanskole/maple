import { z } from "zod";
import { EventIdSchema } from "../events/ids.js";
import { CloudEventSchema } from "../events/cloud-event.js";
import { MessageBodySchema, REACTION_EMOJI } from "../chat/events.js";
import { RoomSchema } from "../chat/rooms.js";

/** The last event id held for each room; a room left out is asked for from its recent history. */
export const SyncRequestSchema = z.object({ after: z.record(z.uuid(), EventIdSchema) });
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

/** A room's recent history, for a room the browser holds nothing of. */
export const ChatPageSchema = z.object({
  events: z.array(CloudEventSchema),
  /** The first message of each thread that has a reply in `events`, if it is not itself there. */
  threadStarts: z.array(CloudEventSchema),
  /** How far back the page reaches. */
  from: z.iso.datetime(),
  /** Whether nothing older exists. */
  atStart: z.boolean(),
});
export type ChatPage = z.infer<typeof ChatPageSchema>;

/**
 * Every readable room. A room missing from `after` gets `page` and empty `events`; a
 * room in `after` gets `page: null` and its newer `events`. `more` says there are still newer ones.
 */
export const SyncResponseSchema = z.object({
  rooms: z.array(
    RoomSchema.extend({
      page: ChatPageSchema.nullable(),
      events: z.array(CloudEventSchema),
      threadStarts: z.array(CloudEventSchema),
      more: z.boolean(),
    }),
  ),
});
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

export const PostMessageRequestSchema = z.object({
  body: MessageBodySchema,
  clientId: z.uuid(),
  parentId: EventIdSchema.nullable(),
});
export type PostMessageRequest = z.infer<typeof PostMessageRequestSchema>;

/** Only the picker's emoji can be added now; older stored ones still parse as events. */
export const ReactRequestSchema = z.object({ emoji: z.enum(REACTION_EMOJI), on: z.boolean() });
export type ReactRequest = z.infer<typeof ReactRequestSchema>;

export const MarkReadRequestSchema = z.object({ eventId: EventIdSchema });
export type MarkReadRequest = z.infer<typeof MarkReadRequestSchema>;

export const MarkReadResponseSchema = z.object({ lastReadAt: z.iso.datetime() });
export type MarkReadResponse = z.infer<typeof MarkReadResponseSchema>;
