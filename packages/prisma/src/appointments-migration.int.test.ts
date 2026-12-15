import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION =
  readdirSync(MIGRATIONS).find((name) => /^\d+_appointments$/.test(name)) ?? "missing_appointments_migration";
const SCHEMA = `scratch_appointments_${process.pid}`;
const HOUSEHOLD = "01a252f3-5100-7000-8000-000000000001";
const ROLES = {
  parent: "01a252f3-5100-7000-8000-000000000002",
  parentWithRead: "01a252f3-5100-7000-8000-000000000003",
  kid: "01a252f3-5100-7000-8000-000000000004",
  sitter: "01a252f3-5100-7000-8000-000000000005",
  parentWithNone: "01a252f3-5100-7000-8000-000000000006",
};
const OTHER_HOUSEHOLDS = ["01a252f3-5100-7000-8000-000000000007", "01a252f3-5100-7000-8000-000000000008"];

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("appointments migration (scratch schema)", () => {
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

    await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [HOUSEHOLD]);
    // Role names are unique per household, so the other parent roles live in households of their own.
    for (const id of OTHER_HOUSEHOLDS) await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [id]);
    const insert = `INSERT INTO "Role" ("id", "householdId", "name", "permissions") VALUES ($1, $2, $3, $4)`;
    await client.query(insert, [ROLES.parent, HOUSEHOLD, "parent", ["create:message@self", "read:member@household"]]);
    await client.query(insert, [ROLES.kid, HOUSEHOLD, "kid", ["create:message@self"]]);
    await client.query(insert, [ROLES.sitter, HOUSEHOLD, "sitter", ["read:member@household"]]);
    await client.query(insert, [ROLES.parentWithRead, OTHER_HOUSEHOLDS[0], "parent", ["read:calendar@household"]]);
    await client.query(insert, [ROLES.parentWithNone, OTHER_HOUSEHOLDS[1], "parent", null]);
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  it("gives a parent role both calendar permissions and keeps its own", async () =>
    expect(await permissions(ROLES.parent)).toEqual([
      "create:message@self",
      "read:member@household",
      "read:calendar@household",
      "update:calendar@household",
    ]));

  it("adds a permission a parent role already holds only once", async () =>
    expect(await permissions(ROLES.parentWithRead)).toEqual(["read:calendar@household", "update:calendar@household"]));

  it("gives a parent role with no permission list both", async () =>
    expect(await permissions(ROLES.parentWithNone)).toEqual(["read:calendar@household", "update:calendar@household"]));

  it("leaves a kid role and a role named sitter alone", async () => {
    expect(await permissions(ROLES.kid)).toEqual(["create:message@self"]);
    expect(await permissions(ROLES.sitter)).toEqual(["read:member@household"]);
  });

  it("leaves an existing household's time zone unset", async () => {
    const result = await client.query<{ timeZone: string | null }>(`SELECT "timeZone" FROM "Household" WHERE "id" = $1`, [
      HOUSEHOLD,
    ]);
    expect(result.rows[0]!.timeZone).toBeNull();
  });
});
