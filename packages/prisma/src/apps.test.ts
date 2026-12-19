import { expect, it, vi } from "vitest";
import { touchGrant } from "./apps.js";

it("sends no query for a grant used less than 15 minutes ago", async () => {
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const now = new Date("2026-12-18T12:00:00Z");
  const usedMinutesAgo = (minutes: number) => ({
    app: { id: "app", name: "App", clientId: "client" },
    memberId: "member",
    scopes: [],
    lastUsedAt: new Date(now.getTime() - minutes * 60_000),
  });

  await touchGrant({ appGrant: { updateMany } } as never, usedMinutesAgo(14), now);
  expect(updateMany).not.toHaveBeenCalled();
  await touchGrant({ appGrant: { updateMany } } as never, usedMinutesAgo(15), now);
  expect(updateMany).toHaveBeenCalledTimes(1);
});
