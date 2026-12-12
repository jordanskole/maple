import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import type { PreTokenGenerationTriggerEvent } from "aws-lambda";
import { describe, expect, it } from "vitest";
import { createHandler, type TriggerDeps } from "./pre-token-generation.js";

function event(sub: string): PreTokenGenerationTriggerEvent {
  return {
    version: "1",
    triggerSource: "TokenGeneration_Authentication",
    region: "us-east-2",
    userPoolId: "us-east-2_test",
    userName: "0193f8e0-0000-7000-8000-000000000000",
    callerContext: { awsSdkVersion: "x", clientId: "client" },
    request: { userAttributes: { sub }, groupConfiguration: { groupsToOverride: [], iamRolesToOverride: [] } },
    response: { claimsOverrideDetails: {} },
  } as unknown as PreTokenGenerationTriggerEvent;
}

describe("pre token generation", () => {
  it("adds exactly memberId, householdId and displayName", async () => {
    const kid = { ...PLACEHOLDER_MEMBERS[2]!, removedAt: null };
    const seen: string[] = [];
    const handler = createHandler({
      findMemberBySub: async (sub) => {
        seen.push(sub);
        return kid;
      },
    });
    const result = await handler(event("sub-kid"));
    expect(seen).toEqual(["sub-kid"]);
    expect(result.response.claimsOverrideDetails.claimsToAddOrOverride).toEqual({
      "maple:memberId": kid.id,
      "maple:householdId": kid.householdId,
      "maple:displayName": kid.displayName,
    });
  });

  it("refuses sign-in when the Cognito user is not linked to a member", async () => {
    const handler = createHandler({ findMemberBySub: async () => null });
    const input = event("sub-unlinked");
    await expect(handler(input)).rejects.toThrow(/not linked/);
    expect(input.response.claimsOverrideDetails.claimsToAddOrOverride).toBeUndefined();
  });

  it("refuses a removed member", async () => {
    const kid = PLACEHOLDER_MEMBERS[2]!;
    const findMemberBySub: TriggerDeps["findMemberBySub"] = async () => ({ ...kid, removedAt: new Date() });
    const input = event("sub-removed");
    const error: unknown = await createHandler({ findMemberBySub })(input).catch((e: unknown) => e);
    expect(String(error)).toMatch(/removed/);
    for (const detail of [kid.displayName, kid.id, kid.householdId, "sub-removed"]) expect(String(error)).not.toContain(detail);
    expect(input.response.claimsOverrideDetails.claimsToAddOrOverride).toBeUndefined();
  });
});
