// @vitest-environment jsdom
import { createRegistries } from "@maple/schema";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { describeProblem, problemAt, problemsUnder } from "./draft.js";
import { useAutomationDraft } from "./useAutomationDraft.js";

// The chat library isn't installed yet.
vi.mock("@maple/library", async (importOriginal) => {
  const library = await importOriginal<typeof import("@maple/library")>();
  return { ...library, registries: createRegistries([...library.libraries, library.chat]) };
});

const ROOM = "01a252f3-3503-7000-8000-000000000001";

/** A schedule, a forecast, and a message. */
function brief(text: string, card?: { v: 1; blocks: { type: "list"; items: string }[] }) {
  const { result } = renderHook(() => useAutomationDraft());
  act(() => {
    result.current.setTrigger("Core.Schedule.Fired");
    result.current.setValues("trigger", { time: "07:00", days: ["mon"], timeZone: "America/Chicago" });
    result.current.addAction("getForecast");
    result.current.setValues(0, { place: "Chicago, IL" });
    result.current.addAction("postMessage");
    result.current.setValues(1, { room: ROOM, text, ...(card && { card }) });
    result.current.setName("Brief");
  });
  return result;
}
const list = (items: string) => ({ v: 1 as const, blocks: [{ type: "list" as const, items }] });

describe("the draft", () => {
  it("names each step as it is added, and saves the name", () => {
    const draft = brief("{{forecast.summary}}");
    expect(draft.current.actions.map((step) => step.name)).toEqual(["forecast", "message"]);
    expect(draft.current.canSave).toBe(true);
    expect(draft.current.validation).toMatchObject({ ok: true, config: { actions: [{ order: 0, name: "forecast" }, { order: 1, name: "message" }] } });
    act(() => draft.current.addAction("getForecast"));
    expect(draft.current.actions[2]!.name).toBe("forecast2");
  });

  it("stays right when a step is renamed", () => {
    const draft = brief("{{forecast.summary}}", list("{{forecast.high}}"));
    act(() => draft.current.renameAction(0, "weather"));
    expect(draft.current.actions[1]!.values).toMatchObject({ text: "{{weather.summary}}", card: list("{{weather.high}}") });
    expect(draft.current.canSave).toBe(true);
  });

  it("gives a step the results of the trigger and the steps before it", () => {
    const draft = brief("x");
    expect(draft.current.resultsOf(1).map((result) => result.name)).toEqual(["trigger", "forecast"]);
    expect(draft.current.resultsOf(0).map((result) => result.name)).toEqual(["trigger"]);
    expect(draft.current.resultsOf("trigger")).toEqual([]);
  });

  it("leaves later placeholders alone when a step is removed, and says which are wrong", () => {
    const draft = brief("{{forecast.summary}}");
    act(() => draft.current.removeAction(0));
    expect(draft.current.actions[0]!.values["text"]).toBe("{{forecast.summary}}");
    expect(draft.current.canSave).toBe(false);
    expect(draft.current.problemsOf(0)).toEqual([{ path: "text", message: "{{forecast.summary}} isn't a result of an earlier step" }]);
  });

  it("finds what is wrong inside a card, and says where in words", () => {
    const draft = brief("ok", { v: 1, blocks: [{ type: "list", items: "fine" }, { type: "list", items: "{{forecast.sumary}}" }] });
    const problems = draft.current.problemsOf(1);
    expect(problems).toEqual([{ path: "card.blocks.1.items", message: "{{forecast.sumary}} isn't a result of an earlier step" }]);
    expect(describeProblem(1, draft.current.actions[1]!, problems[0]!)).toBe("Card, block 2 (List): {{forecast.sumary}} isn't a result of an earlier step");
    const inBlock = problemsUnder(problemsUnder(problems, "card"), "blocks.1");
    expect(problemAt(inBlock, "items")).toMatch(/sumary/);
    expect(problemAt(inBlock, "text")).toBeUndefined();
  });

  it("does not check placeholders before there is a trigger, as the save check doesn't", () => {
    const { result } = renderHook(() => useAutomationDraft());
    act(() => result.current.addAction("getForecast"));
    act(() => result.current.setValues(0, { place: "{{trigger.time}}" }));
    expect(result.current.problemsOf(0)).toEqual([]);
  });

  it("words problems for people", () => {
    const draft = brief("", { v: 1, blocks: [{ type: "list", items: "x".repeat(4001) }] });
    act(() => draft.current.setValues(1, { ...draft.current.actions[1]!.values, room: undefined }));
    expect(draft.current.problemsOf(1)).toEqual([
      { path: "room", message: "Choose a room" },
      { path: "text", message: "Write a message" },
      { path: "card.blocks.0.items", message: "Use at most 4,000 characters" },
    ]);
    expect(describeProblem(1, draft.current.actions[1]!, { path: "room", message: "Choose a room" })).toBe("Room: Choose a room");
  });
});
