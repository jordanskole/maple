import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");
const NEW_MIGRATION =
  readdirSync(MIGRATIONS).find((name) => /^\d+_connected_apps$/.test(name)) ?? "missing_connected_apps_migration";
const SCHEMA = `scratch_connected_apps_${process.pid}`;
const HOUSEHOLDS = [
  "01a252f3-5300-7000-8000-000000000001",
  "01a252f3-5300-7000-8000-000000000002",
  "01a252f3-5300-7000-8000-000000000003",
];
const ROLES = {
  parent: "01a252f3-5300-7000-8000-000000000011",
  kid: "01a252f3-5300-7000-8000-000000000012",
  coach: "01a252f3-5300-7000-8000-000000000013",
  parentWithRead: "01a252f3-5300-7000-8000-000000000014",
  parentWithNone: "01a252f3-5300-7000-8000-000000000015",
};
const PRINCIPAL = "01a252f3-5300-7000-8000-000000000021";
const APPOINTMENT = "01a252f3-5300-7000-8000-000000000022";
const APP_PERMISSIONS = ["read:app@household", "create:app@household", "remove:app@household"];

function sql(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
}

describe.skipIf(!process.env.DATABASE_URL)("connected_apps migration (scratch schema)", () => {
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

    // Role names are unique per household, so each extra parent role lives in a household of its own.
    for (const id of HOUSEHOLDS) await client.query(`INSERT INTO "Household" ("id", "name") VALUES ($1, 'Scratch')`, [id]);
    const insert = `INSERT INTO "Role" ("id", "householdId", "name", "permissions") VALUES ($1, $2, $3, $4)`;
    await client.query(insert, [ROLES.parent, HOUSEHOLDS[0], "parent", ["read:calendar@household"]]);
    await client.query(insert, [ROLES.kid, HOUSEHOLDS[0], "kid", ["read:calendar@household"]]);
    await client.query(insert, [ROLES.coach, HOUSEHOLDS[0], "coach", ["read:member@household"]]);
    await client.query(insert, [ROLES.parentWithRead, HOUSEHOLDS[1], "parent", ["read:app@household"]]);
    await client.query(insert, [ROLES.parentWithNone, HOUSEHOLDS[2], "parent", null]);

    await client.query(`INSERT INTO "Principal" ("id", "kind", "householdId") VALUES ($1, 'member', $2)`, [PRINCIPAL, HOUSEHOLDS[0]]);
    await client.query(`INSERT INTO "Appointment" ("id", "householdId") VALUES ($1, $2)`, [APPOINTMENT, HOUSEHOLDS[0]]);
    await client.query(
      `INSERT INTO "AppointmentVersion" ("appointmentId", "version", "title", "status", "timing", "startDate", "endDate", "extensions", "createdById")
       VALUES ($1, 1, 'Old', 'confirmed', '{}'::jsonb, '2026-12-18', '2026-12-18', '{}'::jsonb, $2)`,
      [APPOINTMENT, PRINCIPAL],
    );
    await client.query(sql(NEW_MIGRATION));
  });

  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.end();
  });

  it("gives parent roles the three app permissions, once each", async () => {
    expect(await permissions(ROLES.parent)).toEqual(["read:calendar@household", ...APP_PERMISSIONS]);
    expect(await permissions(ROLES.parentWithRead)).toEqual(["read:app@household", "create:app@household", "remove:app@household"]);
  });

  it("handles a parent role with no permissions list", async () => expect(await permissions(ROLES.parentWithNone)).toEqual(APP_PERMISSIONS));

  it("leaves kid and other roles alone", async () => {
    expect(await permissions(ROLES.kid)).toEqual(["read:calendar@household"]);
    expect(await permissions(ROLES.coach)).toEqual(["read:member@household"]);
  });

  it("leaves existing appointment versions with no app", async () => {
    const result = await client.query<{ appId: string | null }>(`SELECT "appId" FROM "AppointmentVersion" WHERE "appointmentId" = $1`, [APPOINTMENT]);
    expect(result.rows).toEqual([{ appId: null }]);
  });
});
