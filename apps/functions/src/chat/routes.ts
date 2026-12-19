import { joinRoom, markRead, olderEvents, postMessage, react, syncRooms, type Actor, type ChatDeps } from "@maple/chat";
import {
  MarkReadRequestSchema,
  PERMISSIONS,
  PostMessageRequestSchema,
  ReactRequestSchema,
  SyncRequestSchema,
  type MarkReadResponse,
} from "@maple/schema";
import type { Context } from "hono";
import { z } from "zod";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import type { AppEnv } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

/** A caller here is always a person: agents act through the runner, and connected apps are refused on every chat route. */
const actorOf = (c: Context<AppEnv>): Actor => {
  const caller = c.get("caller");
  return { id: caller.id, kind: "member", householdId: caller.householdId };
};

/** An ISO time with a Z, from 1970 on: older ones can't be a time of any event. */
const QueryTimeSchema = z.iso.datetime().refine((time) => Date.parse(time) >= 0);

function queryTime(c: Context<AppEnv>, name: string): Date | undefined {
  const raw = c.req.query(name);
  if (raw === undefined) return undefined;
  if (!QueryTimeSchema.safeParse(raw).success) {
    throw new ApiError("VALIDATION_ERROR", "The request is not valid.", [{ path: name, message: "Not a time (ISO, ending in Z, from 1970 on)" }]);
  }
  return new Date(raw);
}

function requiredQueryTime(c: Context<AppEnv>, name: string): Date {
  const time = queryTime(c, name);
  if (time === undefined) throw new ApiError("VALIDATION_ERROR", "The request is not valid.", [{ path: name, message: "Required" }]);
  return time;
}

/** Apart from the others: reading and writing Parquet takes DuckDB, so chat has a Lambda of its own. */
export const CHAT_ROUTES: ApiRoute<ChatDeps>[] = [
  {
    method: "POST",
    path: "/v1/chat/sync",
    guard: "signed-in",
    handler: async (c, deps) => {
      const { after } = await readBody(c, SyncRequestSchema);
      return c.json(await syncRooms(deps, actorOf(c), after));
    },
  },
  {
    method: "GET",
    path: "/v1/chat/rooms/:id/events",
    guard: "signed-in",
    handler: async (c, deps) => {
      const before = requiredQueryTime(c, "before");
      const to = queryTime(c, "to");
      return c.json(await olderEvents(deps, actorOf(c), targetId(c), to ? { before, to } : { before }));
    },
  },
  {
    method: "POST",
    path: "/v1/chat/rooms/:id/messages",
    guard: [PERMISSIONS.CREATE_MESSAGE_SELF],
    handler: async (c, deps) => {
      const message = await readBody(c, PostMessageRequestSchema);
      return c.json(await postMessage(deps, actorOf(c), targetId(c), message), 201);
    },
  },
  {
    method: "POST",
    path: "/v1/chat/rooms/:id/messages/:messageId/reactions",
    guard: [PERMISSIONS.CREATE_MESSAGE_SELF],
    handler: async (c, deps) => {
      const reaction = await readBody(c, ReactRequestSchema);
      return c.json(await react(deps, actorOf(c), targetId(c), c.req.param("messageId") ?? "", reaction), 201);
    },
  },
  {
    method: "PUT",
    path: "/v1/chat/rooms/:id/read",
    guard: "signed-in",
    handler: async (c, deps) => {
      const { eventId } = await readBody(c, MarkReadRequestSchema);
      const lastReadAt = await markRead(deps.prisma, actorOf(c), targetId(c), eventId);
      return c.json({ lastReadAt: lastReadAt.toISOString() } satisfies MarkReadResponse);
    },
  },
  {
    method: "POST",
    path: "/v1/chat/rooms/:id/join",
    guard: "signed-in",
    handler: async (c, deps) => {
      await joinRoom(deps.prisma, actorOf(c), targetId(c));
      return c.json({});
    },
  },
];
