import type { ApiClient } from "@maple/identity";
import {
  ChatPageSchema,
  CloudEventSchema,
  MarkReadResponseSchema,
  SyncResponseSchema,
  type ChatPage,
  type CloudEvent,
  type MarkReadResponse,
  type PostMessageRequest,
  type ReactRequest,
  type SyncRequest,
  type SyncResponse,
} from "@maple/schema";
import { z } from "zod";

const roomPath = (roomId: string) => `/v1/chat/rooms/${encodeURIComponent(roomId)}`;

/** Every call the chat store makes to the API. */
export const chatApi = (client: ApiClient) => ({
  sync: (after: SyncRequest["after"]): Promise<SyncResponse> =>
    client.request("POST", "/v1/chat/sync", { schema: SyncResponseSchema, body: { after } satisfies SyncRequest }),
  /** The events before a time; `to` asks to reach back at least that far. */
  older: (roomId: string, range: { before: string; to?: string }): Promise<ChatPage> =>
    client.request("GET", `${roomPath(roomId)}/events?${new URLSearchParams(range)}`, { schema: ChatPageSchema }),
  post: (roomId: string, message: PostMessageRequest): Promise<CloudEvent> =>
    client.request("POST", `${roomPath(roomId)}/messages`, { schema: CloudEventSchema, body: message }),
  react: (roomId: string, messageId: string, reaction: ReactRequest): Promise<CloudEvent> =>
    client.request("POST", `${roomPath(roomId)}/messages/${encodeURIComponent(messageId)}/reactions`, { schema: CloudEventSchema, body: reaction }),
  markRead: (roomId: string, eventId: string): Promise<MarkReadResponse> =>
    client.request("PUT", `${roomPath(roomId)}/read`, { schema: MarkReadResponseSchema, body: { eventId } }),
  join: async (roomId: string): Promise<void> => {
    await client.request("POST", `${roomPath(roomId)}/join`, { schema: z.object({}) });
  },
});
export type ChatApi = ReturnType<typeof chatApi>;
