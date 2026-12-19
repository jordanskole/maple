import { describe, expect, it } from "vitest";
import { takeTurn } from "./test-turns.js";

describe.skipIf(!process.env.DATABASE_URL)("taking turns on the test database (local Postgres)", () => {
  // Not the suites' own key: this suite is holding that one while it runs.
  const KEY = 860_118_000 + (process.pid % 1000);
  const url = process.env.DATABASE_URL ?? "";

  it("makes the second wait until the first is done", async () => {
    const order: string[] = [];
    const endFirst = await takeTurn(url, KEY);
    const second = takeTurn(url, KEY).then((end) => {
      order.push("second starts");
      return end;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    order.push("first ends");
    await endFirst();
    await (await second)();
    expect(order).toEqual(["first ends", "second starts"]);
  });
});
