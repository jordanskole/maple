import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION = readdirSync(MIGRATIONS).find((name) => /^\d+_mailboxes$/.test(name)) ?? "missing_mailboxes_migration";
const SCHEMA = `scratch_mailboxes_${process.pid}`;
const HOUSEHOLDS = [
  "01a252f3-5300-7000-8000-000000000001",
  "01a252f3-5300-7000-8000-000000000002",
  "01a252f3-5300-7000-8000-000000000003",
];
const ROLES = {
  parent: "01a252f3-5300-7000-8000-000000000011",
  kid: "01a252f3-5300-7000-8000-000000000012",
  coach: "01a252f3-5300-7000-8000-000000000013",
  parentWithMail: "01a252f3-5300-7000-8000-000000000014",
  parentWithNone: "01a252f3-5300-7000-8000-000000000015",
};

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("mailboxes migration (scratch schema)", () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

  async function permissions(id: string): Promise<string[] | null> {
    const result = await client.query<{ permissions: string[] | null }>(`SELECT "permissions" FROM "Role" WHERE "id" = $1`, [id]);
    return result.rows[0]!.permissions;
  }

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${SCHEMA}"`);
    await client.query(`SET search_path TO "${SCHEMA}"`);
    const earlier = readdirSync(MIGRATIONS)
      .filter((name) => /^\d+_/.test(name) && name < NEW_MIGRATION)
      .sort();
    for (const name of earlier) await client.query(sql(name));

    // Role names are unique per household, so repeated names live in households of their own.
    for (const id of HOUSEHOLDS) await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [id]);
    const insert = `INSERT INTO "Role" ("id", "householdId", "name", "permissions") VALUES ($1, $2, $3, $4)`;
    await client.query(insert, [ROLES.parent, HOUSEHOLDS[0], "parent", ["read:calendar@household"]]);
    await client.query(insert, [ROLES.kid, HOUSEHOLDS[0], "kid", ["create:message@self"]]);
    await client.query(insert, [ROLES.coach, HOUSEHOLDS[0], "coach", ["read:member@household"]]);
    await client.query(insert, [ROLES.parentWithMail, HOUSEHOLDS[1], "parent", ["read:mail@self"]]);
    await client.query(insert, [ROLES.parentWithNone, HOUSEHOLDS[2], "parent", null]);
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  it("gives parent roles read:mail@self", async () =>
    expect(await permissions(ROLES.parent)).toEqual(["read:calendar@household", "read:mail@self"]));

  it("doesn't add it twice", async () => expect(await permissions(ROLES.parentWithMail)).toEqual(["read:mail@self"]));

  it("handles a role with no permissions list", async () => expect(await permissions(ROLES.parentWithNone)).toEqual(["read:mail@self"]));

  it("leaves kid and other roles alone", async () => {
    expect(await permissions(ROLES.kid)).toEqual(["create:message@self"]);
    expect(await permissions(ROLES.coach)).toEqual(["read:member@household"]);
  });

  it("never adds read:mail@owner", async () => {
    for (const id of Object.values(ROLES)) expect(await permissions(id)).not.toContain("read:mail@owner");
  });
});
