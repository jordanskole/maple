import { describe, expect, it } from "vitest";
import { AutomationInstanceStatusSchema } from "./instance-status.js";

describe("AutomationInstanceStatusSchema", () => {
  it("accepts running, done and failed only", () => {
    expect(AutomationInstanceStatusSchema.options).toEqual(["running", "done", "failed"]);
  });
});
