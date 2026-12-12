import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION = readdirSync(MIGRATIONS).find((name) => /^\d+_rooms$/.test(name)) ?? "missing_rooms_migration";
const SCHEMA = `scratch_rooms_${process.pid}`;
const HOUSEHOLD = "01a252f3-5000-7000-8000-000000000001";
const EMPTY_HOUSEHOLD = "01a252f3-5000-7000-8000-000000000002";
const PERSON_A = "01a252f3-5000-7000-8000-000000000003";
const PERSON_B = "01a252f3-5000-7000-8000-000000000004";
const REMOVED = "01a252f3-5000-7000-8000-000000000005";
const AGENT = "01a252f3-5000-7000-8000-000000000006";

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("rooms migration (scratch schema)", () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${SCHEMA}"`);
    await client.query(`SET search_path TO "${SCHEMA}"`);

    const earlier = readdirSync(MIGRATIONS)
      .filter((name) => /^\d+_/.test(name) && name < NEW_MIGRATION)
      .sort();
    for (const name of earlier) await client.query(sql(name));

    for (const id of [HOUSEHOLD, EMPTY_HOUSEHOLD]) {
      await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [id]);
    }
    for (const [id, name, removed] of [
      [PERSON_A, "Scratch A", false],
      [PERSON_B, "Scratch B", false],
      [REMOVED, "Scratch removed", true],
    ] as const) {
      await client.query(`INSERT INTO "Principal" ("id", "kind", "householdId") VALUES ($1, 'member', $2)`, [id, HOUSEHOLD]);
      await client.query(`INSERT INTO "Member" ("id", "householdId", "displayName", "removedAt") VALUES ($1, $2, $3, $4)`, [
        id,
        HOUSEHOLD,
        name,
        removed ? new Date() : null,
      ]);
    }
    await client.query(`INSERT INTO "Principal" ("id", "kind", "householdId") VALUES ($1, 'agent', $2)`, [AGENT, HOUSEHOLD]);
    await client.query(
      `INSERT INTO "Agent" ("id", "householdId", "handle", "displayName", "permissions") VALUES ($1, $2, 'scratch', 'Scratch agent', '{}')`,
      [AGENT, HOUSEHOLD],
    );
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  it("makes one public Family room in each household", async () => {
    const result = await client.query<{ householdId: string; name: string; visibility: string }>(
      `SELECT "householdId", "name", "visibility"::text AS visibility FROM "Room" ORDER BY "householdId"`,
    );
    expect(result.rows).toEqual([
      { householdId: HOUSEHOLD, name: "Family", visibility: "public" },
      { householdId: EMPTY_HOUSEHOLD, name: "Family", visibility: "public" },
    ]);
  });

  it("joins the current people and the agents, not the removed person", async () => {
    const result = await client.query<{ principalId: string }>(
      `SELECT rm."principalId" FROM "RoomMember" rm JOIN "Room" r ON r."id" = rm."roomId" WHERE r."householdId" = $1`,
      [HOUSEHOLD],
    );
    expect(result.rows.map((row) => row.principalId).sort()).toEqual([PERSON_A, PERSON_B, AGENT].sort());
    const empty = await client.query(
      `SELECT 1 FROM "RoomMember" rm JOIN "Room" r ON r."id" = rm."roomId" WHERE r."householdId" = $1`,
      [EMPTY_HOUSEHOLD],
    );
    expect(empty.rowCount).toBe(0);
  });
});
