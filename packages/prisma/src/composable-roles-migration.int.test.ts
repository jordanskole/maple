import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION = "20261211130000_composable_roles";
const SCHEMA = `scratch_composable_roles_${process.pid}`;
const HOUSEHOLD = "01a252f3-4000-7000-8000-000000000001";
const PARENT = "01a252f3-4000-7000-8000-000000000002";
const KID = "01a252f3-4000-7000-8000-000000000003";

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("composable_roles migration (scratch schema)", () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${SCHEMA}"`);
    await client.query(`SET search_path TO "${SCHEMA}"`);

    const earlier = readdirSync(MIGRATIONS)
      .filter((name) => /^\d+_/.test(name) && name < NEW_MIGRATION)
      .sort();
    for (const name of earlier) await client.query(sql(name));

    await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [HOUSEHOLD]);
    for (const [id, name, role] of [
      [PARENT, "Scratch parent", "parent"],
      [KID, "Scratch kid", "kid"],
    ]) {
      await client.query(`INSERT INTO "Principal" ("id", "kind", "householdId") VALUES ($1, 'member', $2)`, [id, HOUSEHOLD]);
      await client.query(
        `INSERT INTO "Member" ("id", "householdId", "displayName", "role") VALUES ($1, $2, $3, $4::"Role")`,
        [id, HOUSEHOLD, name, role],
      );
    }
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  async function roleOf(memberId: string): Promise<string[]> {
    const result = await client.query<{ name: string }>(
      `SELECT r."name" FROM "MemberRole" mr JOIN "Role" r ON r."id" = mr."roleId" WHERE mr."memberId" = $1`,
      [memberId],
    );
    return result.rows.map((row) => row.name);
  }

  it("gives each existing member the role matching their old one", async () => {
    expect(await roleOf(PARENT)).toEqual(["parent"]);
    expect(await roleOf(KID)).toEqual(["kid"]);
  });

  it("gives the migrated roles exactly the starter permissions", async () => {
    const result = await client.query<{ name: string; permissions: string[] }>(
      `SELECT "name", "permissions" FROM "Role" WHERE "householdId" = $1`,
      [HOUSEHOLD],
    );
    const byName = Object.fromEntries(result.rows.map((row) => [row.name, [...row.permissions].sort()]));
    // Literal lists, frozen with the migration: they are what it inserted, not what STARTER_ROLES says today.
    expect(byName).toEqual({
      parent: [
        "assign:role@household",
        "create:automation@household",
        "create:member@household",
        "create:message@self",
        "read:automation@household",
        "read:member@household",
        "remove:member@household",
        "update:member@household",
      ],
      kid: ["create:message@self"],
    });
  });

  it("leaves Member.role readable for the previous release", async () => {
    const result = await client.query<{ id: string; role: string }>(
      `SELECT "id", "role"::text AS role FROM "Member" WHERE "householdId" = $1`,
      [HOUSEHOLD],
    );
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row.role]));
    expect(byId).toEqual({ [PARENT]: "parent", [KID]: "kid" });
  });
});
