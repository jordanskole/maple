import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineAction, type ActionDef } from "./actions.js";
import { defineEvent } from "./events.js";
import { createRegistries, type Library } from "./library.js";

const permission = "create:automation@household" as const;
const event = (type: string) => defineEvent({ type, label: "Thing", description: "d", data: z.object({}) });
const action = (over: Partial<ActionDef> = {}): ActionDef =>
  defineAction({ type: "noteIt", label: "Note it", description: "d", params: z.object({}), permission, output: z.object({}), run: async () => ({}), ...over });
const library = (name: string, parts: Partial<Library>): Library => ({ name, events: [], actions: [], ...parts });

describe("createRegistries", () => {
  it("collects the events and actions of every library", () => {
    const { events, actions } = createRegistries([
      library("mail", { events: [event("Mail.Dates.Extracted")] }),
      library("notes", { actions: [action()] }),
    ]);
    expect([...events.keys()]).toEqual(["Mail.Dates.Extracted"]);
    expect([...actions.keys()]).toEqual(["noteIt"]);
  });

  it("throws when two libraries define the same event type", () => {
    const mail = library("mail", { events: [event("Mail.Dates.Extracted")] });
    expect(() => createRegistries([mail, { ...mail, name: "other" }])).toThrow(/Mail\.Dates\.Extracted/);
  });

  it("throws when two libraries define the same action type", () => {
    const notes = library("notes", { actions: [action()] });
    expect(() => createRegistries([notes, { ...notes, name: "other" }])).toThrow(/noteIt/);
  });

  it("throws on an action type that is not lowerCamelCase", () => {
    expect(() => createRegistries([library("x", { actions: [action({ type: "SendEmail" })] })])).toThrow(/SendEmail/);
  });

  it("throws on an action that nothing runs", () => {
    expect(() => createRegistries([library("x", { actions: [action({ run: undefined })] })])).toThrow(/noteIt.*run/);
  });

  it("throws on an action that runs but does not describe its output", () => {
    expect(() => createRegistries([library("x", { actions: [action({ output: undefined })] })])).toThrow(/noteIt.*output/);
  });

  it("refuses a trigger or action with a blank label", () => {
    expect(() => createRegistries([library("x", { events: [{ ...event("A.B.C"), label: "  " }] })])).toThrow('Event "A.B.C" needs a label');
    expect(() => createRegistries([library("x", { actions: [action({ label: "" })] })])).toThrow('Action "noteIt" needs a label');
  });

  it("accepts an action the runner handles itself", () => {
    const wait = action({ type: "wait", run: undefined, output: undefined, handledByRunner: true });
    expect(createRegistries([library("core", { actions: [wait] })]).actions.has("wait")).toBe(true);
  });
});
