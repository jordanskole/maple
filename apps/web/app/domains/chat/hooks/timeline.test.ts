import { describe, expect, it } from "vitest";
import { at, PARENT_B, says } from "../ui/testChat";
import { timelineOf } from "./timeline";

describe("timelineOf", () => {
  it("shows a message dated just before its room, once nothing older is left", () => {
    const early = says(0, PARENT_B, "first");
    const from = new Date(at(0).getTime() + 50).toISOString();
    const items = (atStart: boolean) => timelineOf({ messages: [early], from, atStart }, undefined, {}, undefined, new Set()).items;
    expect(items(true)).toMatchObject([{ kind: "message", message: early }]);
    // Until then it may be an old thread's first message, with others missing after it.
    expect(items(false)).toEqual([]);
  });
});
