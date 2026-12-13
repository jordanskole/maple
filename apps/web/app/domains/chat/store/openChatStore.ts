import type { ApiClient } from "@maple/identity";
import { openDuckDb } from "~/lib/duckdb";
import { chatApi } from "../api/client";
import { createChatCache } from "./chatCache";
import { createChatStore, type ChatStore } from "./chatStore";
import { createEventTable } from "./eventTable";

/** A member's chat store on this page's DuckDB, this device's cache and our API. Nothing happens until `start`. */
export function openChatStore(memberId: string, client: ApiClient): ChatStore {
  return createChatStore({
    memberId,
    api: chatApi(client),
    openTable: async () => createEventTable(await openDuckDb()),
    cache: createChatCache(memberId),
  });
}
