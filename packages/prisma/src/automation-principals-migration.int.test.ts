import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION =
  readdirSync(MIGRATIONS).find((name) => /^\d+_automation_principals$/.test(name)) ?? "missing_automation_principals_migration";
const SCHEMA = `scratch_automation_principals_${process.pid}`;
const HOUSEHOLDS = ["01a252f3-5300-7000-8000-000000000001", "01a252f3-5300-7000-8000-000000000002"] as const;
const PEOPLE = ["01a252f3-5300-7000-8000-000000000011", "01a252f3-5300-7000-8000-000000000012"] as const;
const DEFINITIONS = [
  { id: "01a252f3-5300-7000-8000-000000000021", home: 0 },
  { id: "01a252f3-5300-7000-8000-000000000022", home: 0 },
  { id: "01a252f3-5300-7000-8000-000000000023", home: 1 },
] as const;

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("automation_principals migration (scratch schema)", () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

  /** An automation as the previous release writes it: no principal, and no author on the version. */
  async function insertAsBefore(id: string, home: 0 | 1): Promise<void> {
    await client.query(
      `INSERT INTO "AutomationDefinition" ("id", "householdId", "name", "createdById", "createdByMemberId") VALUES ($1, $2, 'Scratch', $3, $3)`,
      [id, HOUSEHOLDS[home], PEOPLE[home]],
    );
    await client.query(`INSERT INTO "AutomationVersion" ("definitionId", "version", "config") VALUES ($1, 1, '{}')`, [id]);
  }

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${SCHEMA}"`);
    await client.query(`SET search_path TO "${SCHEMA}"`);
    const earlier = readdirSync(MIGRATIONS)
      .filter((name) => /^\d+_/.test(name) && name < NEW_MIGRATION)
      .sort();
    for (const name of earlier) await client.query(sql(name));

    for (const [index, id] of PEOPLE.entries()) {
      await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [HOUSEHOLDS[index]]);
      await client.query(`INSERT INTO "Principal" ("id", "kind", "householdId") VALUES ($1, 'member', $2)`, [id, HOUSEHOLDS[index]]);
      await client.query(`INSERT INTO "Member" ("id", "householdId", "displayName") VALUES ($1, $2, 'Scratch')`, [id, HOUSEHOLDS[index]]);
    }
    for (const { id, home } of DEFINITIONS) await insertAsBefore(id, home);
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  it("the backfill gives every existing definition a principal of its own, in its household", async () => {
    const { rows } = await client.query<{ id: string; principalId: string; kind: string; householdId: string }>(
      `SELECT d."id", p."id" AS "principalId", p."kind"::text AS kind, p."householdId"
       FROM "AutomationDefinition" d JOIN "Principal" p ON p."id" = d."principalId" ORDER BY d."id"`,
    );
    expect(rows.map(({ id, kind, householdId }) => ({ id, kind, householdId }))).toEqual(
      DEFINITIONS.map(({ id, home }) => ({ id, kind: "automation", householdId: HOUSEHOLDS[home] })),
    );
    expect(new Set(rows.map((row) => row.principalId)).size).toBe(DEFINITIONS.length);
    const all = await client.query(`SELECT 1 FROM "Principal" WHERE "kind" = 'automation'`);
    expect(all.rowCount).toBe(DEFINITIONS.length);
  });

  it("leaves the author of an existing version unsaid", async () => {
    const { rows } = await client.query<{ createdById: string | null }>(`SELECT "createdById" FROM "AutomationVersion"`);
    expect(rows).toEqual(DEFINITIONS.map(() => ({ createdById: null })));
  });

  it("still takes an automation written by the previous release", async () => {
    const id = "01a252f3-5300-7000-8000-000000000029";
    await insertAsBefore(id, 0);
    const { rows } = await client.query(`SELECT "principalId" FROM "AutomationDefinition" WHERE "id" = $1`, [id]);
    expect(rows).toEqual([{ principalId: null }]);
  });
});
