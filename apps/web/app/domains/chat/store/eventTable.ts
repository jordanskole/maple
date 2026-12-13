import { CloudEventSchema, type CloudEvent } from "@maple/schema";
import type { Sql } from "~/lib/duckdb";
import { createQueue } from "~/lib/queue";

/** Chat events in the browser's DuckDB. */
export type EventTable = {
  /** Adds the events it doesn't have yet: all of them, or none if it fails. */
  merge(events: readonly CloudEvent[]): Promise<void>;
  /** A room's events, oldest first. */
  ofRoom(roomId: string): Promise<CloudEvent[]>;
  /** Deletes the events of every other room. */
  keepRooms(roomIds: readonly string[]): Promise<void>;
};

const COLUMNS = Object.keys(CloudEventSchema.shape);
const ROWS_PER_INSERT = 100;
const placeholders = (count: number, one: string) => Array.from({ length: count }, () => one).join(", ");
const ROW = `(${placeholders(COLUMNS.length, "?")})`;

/** `data` is JSON as text: reading JSON in SQL would need an extension. */
function toRow({ data, ...attributes }: CloudEvent): (string | null)[] {
  const values: Record<string, string | undefined> = { ...attributes, data: JSON.stringify(data) };
  return COLUMNS.map((column) => values[column] ?? null);
}

function toEvent(row: Record<string, string | null>): CloudEvent {
  const { data, ...attributes } = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  return CloudEventSchema.parse({ ...attributes, ...(data ? { data: JSON.parse(data) } : {}) });
}

/** The page has one connection, so every table's work takes turns on it, and only the newest table's is done. */
const onConnection = new WeakMap<Sql, { inTurn: ReturnType<typeof createQueue>; newest: symbol }>();

/**
 * Starts an empty table in place of the one before, which may hold the last person's chat. From then on the earlier
 * one does nothing and gives nothing.
 */
export async function createEventTable(sql: Sql): Promise<EventTable> {
  const me = Symbol();
  const connection = onConnection.get(sql) ?? { inTurn: createQueue(), newest: me };
  onConnection.set(sql, connection);
  connection.newest = me;
  const ifNewest = <T>(otherwise: T, job: () => Promise<T>) =>
    connection.inTurn(async () => (connection.newest === me ? job() : otherwise));

  const columns = COLUMNS.map((name) => `"${name}" VARCHAR${name === "id" ? " PRIMARY KEY" : ""}`).join(", ");
  await ifNewest(undefined, async () => void (await sql.run(`CREATE OR REPLACE TABLE chat_events (${columns})`)));

  return {
    merge: (events) =>
      ifNewest(undefined, async () => {
        if (events.length === 0) return;
        await sql.run("BEGIN");
        try {
          for (let i = 0; i < events.length; i += ROWS_PER_INSERT) {
            const rows = events.slice(i, i + ROWS_PER_INSERT).map(toRow);
            await sql.run(`INSERT OR IGNORE INTO chat_events VALUES ${placeholders(rows.length, ROW)}`, rows.flat());
          }
          await sql.run("COMMIT");
        } catch (error) {
          await sql.run("ROLLBACK");
          throw error;
        }
      }),
    ofRoom: (roomId) =>
      ifNewest<CloudEvent[]>([], async () =>
        (await sql.run("SELECT * FROM chat_events WHERE roomid = ? ORDER BY id", [roomId])).map(toEvent),
      ),
    keepRooms: (roomIds) =>
      ifNewest(undefined, async () => {
        const others = roomIds.length === 0 ? "" : ` WHERE roomid IS NULL OR roomid NOT IN (${placeholders(roomIds.length, "?")})`;
        await sql.run(`DELETE FROM chat_events${others}`, roomIds);
      }),
  };
}
