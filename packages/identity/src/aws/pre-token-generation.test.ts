import { inspect } from "node:util";
import { PLACEHOLDER_MEMBERS } from "@maple/schema";
import type { PreTokenGenerationTriggerEvent, PreTokenGenerationV2TriggerEvent } from "aws-lambda";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHandler, type TriggerDeps } from "./pre-token-generation.js";

type TriggerEvent = PreTokenGenerationTriggerEvent | PreTokenGenerationV2TriggerEvent;

const KID = PLACEHOLDER_MEMBERS[2]!;
const SUB = "sub-kid";
const EMAIL = "kid@example.com";
const USER_NAME = "0193f8e0-0000-7000-8000-000000000000";
const WEB = "web-client";
const APP = "app-client";

const THREE_CLAIMS = {
  "maple:memberId": KID.id,
  "maple:householdId": KID.householdId,
  "maple:displayName": KID.displayName,
};

/** An event as Cognito sends it: the response is empty, under the key its version uses. */
function event(version: string, clientId: string, userAttributes: Record<string, string> = { sub: SUB, email: EMAIL }): TriggerEvent {
  return {
    version,
    triggerSource: "TokenGeneration_HostedAuth",
    region: "us-east-2",
    userPoolId: "us-east-2_test",
    userName: USER_NAME,
    callerContext: { awsSdkVersion: "x", clientId },
    request: {
      userAttributes,
      groupConfiguration: { groupsToOverride: [], iamRolesToOverride: [] },
      ...(version === "1" ? {} : { scopes: clientId === APP ? ["maple/api"] : ["openid", "profile"] }),
    },
    response: version === "1" ? { claimsOverrideDetails: {} } : { claimsAndScopeOverrideDetails: {} },
  } as unknown as TriggerEvent;
}

/** KID is signed in, APP is an app and KID has allowed it, unless overridden. */
function deps(overrides: Partial<TriggerDeps> = {}) {
  return {
    findMemberBySub: vi.fn<TriggerDeps["findMemberBySub"]>(overrides.findMemberBySub ?? (async () => ({ ...KID, removedAt: null }))),
    isApp: vi.fn<TriggerDeps["isApp"]>(overrides.isApp ?? (async (clientId) => clientId === APP)),
    hasGrant: vi.fn<TriggerDeps["hasGrant"]>(overrides.hasGrant ?? (async () => true)),
  };
}

/** The error the app would be shown. Also checks that the response was left without claims, and what a refusal logs. */
async function refusal(using: TriggerDeps, input: TriggerEvent): Promise<Error> {
  const before = structuredClone(input.response);
  const error: unknown = await createHandler(using)(input).catch((e: unknown) => e);
  if (!(error instanceof Error)) throw new Error("The trigger did not refuse");
  expect(input.response).toEqual(before);
  for (const detail of [KID.displayName, KID.id, KID.householdId, SUB, EMAIL, USER_NAME, WEB, APP]) {
    expect(error.message).not.toContain(detail);
  }
  expect(error.cause).toBeUndefined();
  if (error.message.startsWith("Sign-in refused")) {
    expect(warned.mock.calls).toEqual([[error.message, origin(input.version, input.callerContext.clientId)]]);
    expect(errored).not.toHaveBeenCalled();
    expectNothingPersonalLogged();
  }
  return error;
}

const warned = vi.spyOn(console, "warn");
const errored = vi.spyOn(console, "error");
beforeEach(() => [warned, errored].forEach((spy) => spy.mockReset().mockImplementation(() => undefined)));

/** What a log line may say about the event: never the person. */
const origin = (version: string, clientId: string) => ({ version, triggerSource: "TokenGeneration_HostedAuth", clientId });

function expectNothingPersonalLogged() {
  // As the console prints it: JSON would leave out an error's message.
  const lines = inspect([...warned.mock.calls, ...errored.mock.calls], { depth: null });
  for (const detail of [KID.displayName, KID.id, KID.householdId, SUB, EMAIL, USER_NAME]) expect(lines).not.toContain(detail);
}

describe("the web client", () => {
  it("gets the three claims in its ID token under event version 1", async () => {
    const using = deps();
    const result = await createHandler(using)(event("1", WEB));
    expect(result.response).toEqual({ claimsOverrideDetails: { claimsToAddOrOverride: THREE_CLAIMS } });
    expect(using.findMemberBySub.mock.calls).toEqual([[SUB]]);
    expect([...warned.mock.calls, ...errored.mock.calls]).toEqual([]);
  });

  it("gets the same three in its ID token, and nothing in its access token, under version 2", async () => {
    const result = await createHandler(deps())(event("2", WEB));
    expect(result.response).toEqual({
      claimsAndScopeOverrideDetails: { idTokenGeneration: { claimsToAddOrOverride: THREE_CLAIMS } },
    });
  });

  it.each(["1", "2"])("needs no grant, and one lookup more than the member, under version %s", async (version) => {
    const using = deps({ hasGrant: async () => false });
    await createHandler(using)(event(version, WEB));
    expect(using.isApp.mock.calls).toEqual([[WEB]]);
    expect(using.hasGrant).not.toHaveBeenCalled();
  });
});

describe("an app", () => {
  it("gets only the member id, in its access token, for a person who allowed it", async () => {
    const using = deps();
    const result = await createHandler(using)(event("2", APP));
    expect(result.response).toEqual({
      claimsAndScopeOverrideDetails: { accessTokenGeneration: { claimsToAddOrOverride: { "maple:memberId": KID.id } } },
    });
    expect(using.hasGrant.mock.calls).toEqual([[APP, KID.id]]);
  });

  // A removed app is the same case: `isApp` still knows it, and it has no grant.
  it.each(["1", "2"])("is refused without a grant, under version %s", async (version) => {
    const error = await refusal(deps({ hasGrant: async () => false }), event(version, APP));
    expect(error.message).toBe("Sign-in refused: this person has not allowed this app");
  });

  it("is refused even with a grant under version 1, which can't add to an access token", async () => {
    const error = await refusal(deps(), event("1", APP));
    expect(error.message).toBe("Sign-in refused: apps can't connect yet");
  });
});

describe.each(["1", "2"])("anyone, under event version %s", (version) => {
  describe.each([WEB, APP])("through %s", (clientId) => {
    it("is refused when the Cognito user is not linked to a member", async () => {
      const error = await refusal(deps({ findMemberBySub: async () => null }), event(version, clientId));
      expect(error.message).toBe("Sign-in refused: this account is not linked to a member");
    });

    it("is refused when the member was removed", async () => {
      const error = await refusal(deps({ findMemberBySub: async () => ({ ...KID, removedAt: new Date() }) }), event(version, clientId));
      expect(error.message).toBe("Sign-in refused: this person was removed from the household");
    });

    it("is refused without a sub, and nothing is looked up", async () => {
      const using = deps();
      const error = await refusal(using, event(version, clientId, { email: EMAIL }));
      expect(error.message).toBe("Sign-in refused: the user has no sub");
      expect(using.findMemberBySub).not.toHaveBeenCalled();
    });
  });

  // Cognito sends the message of whatever is thrown here to the calling app.
  it.each(["findMemberBySub", "isApp", "hasGrant"] as const)("learns nothing when %s fails, and the real error is logged", async (lookup) => {
    const real = new Error(`Can't reach db.internal:5432 for ${KID.displayName} ${KID.id}`);
    const error = await refusal(deps({ [lookup]: async () => Promise.reject(real) }), event(version, APP));
    expect(error.message).toBe("Sign-in failed: try again later");
    expect(error.stack).not.toContain("db.internal");
    expect(errored.mock.calls).toEqual([["Pre token generation failed:", origin(version, APP), real]]);
    expect(warned).not.toHaveBeenCalled();
  });

  it("learns nothing when the member is not valid", async () => {
    const error = await refusal(deps({ findMemberBySub: async () => ({ ...KID, displayName: "", removedAt: null }) }), event(version, WEB));
    expect(error.message).toBe("Sign-in failed: try again later");
    expect(errored.mock.calls).toEqual([["Pre token generation failed:", origin(version, WEB), expect.any(Error)]]);
    expectNothingPersonalLogged();
  });
});

it.each(["3", "", "1.0"])("refuses event version %j, which is neither", async (version) => {
  const error = await refusal(deps(), event(version, WEB));
  expect(error.message).toBe("Sign-in refused: unexpected event version");
});
