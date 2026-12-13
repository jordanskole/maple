import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import { AgentRun, RunRegistry, TooManyRunsError, type Envelope, type SaveAnswer } from "./runs.js";
import { scriptedRun } from "./test-model.js";

const VERSION_ID = "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7d";
const MESSAGE_ID = "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7e";

const textEvent = (text: string) =>
  ({
    type: "modelStreamUpdateEvent",
    event: { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text } },
  }) as unknown as AgentStreamEvent;

const resultEvent = (text: string, stopReason = "endTurn") =>
  ({
    type: "agentResultEvent",
    result: { stopReason, lastMessage: { content: [{ type: "textBlock", text }] } },
  }) as unknown as AgentStreamEvent;

const redactEvent = (text: string) =>
  ({
    type: "modelStreamUpdateEvent",
    event: { type: "modelRedactionEvent", outputRedaction: { replaceContent: text } },
  }) as unknown as AgentStreamEvent;

async function* stream(...events: AgentStreamEvent[]): AsyncGenerator<AgentStreamEvent> {
  for (const event of events) {
    await Promise.resolve();
    yield event;
  }
}

/** A stream that runs until it is cancelled. */
function hang(signal: AbortSignal): AsyncGenerator<AgentStreamEvent> {
  // eslint-disable-next-line require-yield
  return (async function* () {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  })();
}

function collect(run: AgentRun, after = 0): Promise<Envelope[]> {
  return new Promise((resolve) => {
    const seen: Envelope[] = [];
    run.subscribe(after, (event) => {
      seen.push(event);
      if (event.type === "final") resolve(seen);
    });
  });
}

describe("RunRegistry", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("numbers events from 1 and ends with one final", async () => {
    const registry = new RunRegistry();
    const run = registry.start(() => stream(textEvent("Hel"), textEvent("lo"), resultEvent("Hello")), VERSION_ID);
    const events = await collect(run);
    expect(events.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(events.map((e) => e.type)).toEqual(["text", "text", "final"]);
    expect(events[2]).toMatchObject({ status: "complete", text: "Hello", agentVersionId: VERSION_ID });
    expect(run.finished).toBe(true);
    expect(registry.get(run.id)).toBe(run);
  });

  it("replays from the event after `after`", async () => {
    const registry = new RunRegistry();
    const run = registry.start(() => stream(textEvent("a"), textEvent("b"), textEvent("c"), resultEvent("abc")), VERSION_ID);
    await collect(run);
    const replay = await collect(run, 2);
    expect(replay.map((e) => e.id)).toEqual([3, 4]);
  });

  it("still delivers the final to a subscriber that arrives after the run finished", async () => {
    const registry = new RunRegistry();
    const run = registry.start(() => stream(resultEvent("done")), VERSION_ID);
    await collect(run);
    const late = await collect(run);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ type: "final", text: "done" });
  });

  it("gives an error final with empty text when the stream throws, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = new RunRegistry();
    // eslint-disable-next-line require-yield
    async function* boom(): AsyncGenerator<AgentStreamEvent> {
      throw new Error("account 123456789012 denied");
    }
    const run = registry.start(() => boom(), VERSION_ID);
    const events = await collect(run);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "final", status: "error", text: "", agentVersionId: VERSION_ID });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[1]).toMatchObject({ message: "account 123456789012 denied" });
    expect(JSON.stringify(events)).not.toContain("123456789012");
  });

  it("forgets a run ttlMs after it ends", async () => {
    vi.useFakeTimers();
    const registry = new RunRegistry({ ttlMs: 1000 });
    const run = registry.start(() => stream(resultEvent("x")), VERSION_ID);
    await vi.advanceTimersByTimeAsync(10);
    expect(run.finished).toBe(true);
    expect(registry.get(run.id)).toBe(run);
    await vi.advanceTimersByTimeAsync(1000);
    expect(registry.get(run.id)).toBeUndefined();
  });

  it("keeps a run going when a subscriber throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = new RunRegistry();
    const run = registry.start(() => stream(textEvent("a"), resultEvent("a")), VERSION_ID);
    run.subscribe(0, () => {
      throw new Error("bad subscriber");
    });
    const events = await collect(run);
    expect(events.map((e) => e.type)).toEqual(["text", "final"]);
    expect(log).toHaveBeenCalled();
  });

  it("isolates a listener that throws during replay", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = new RunRegistry();
    const run = registry.start(() => stream(textEvent("a"), resultEvent("a")), VERSION_ID);
    await collect(run);
    const seen: number[] = [];
    run.subscribe(0, (event) => {
      seen.push(event.id);
      throw new Error("bad replay listener");
    });
    expect(seen).toEqual([1, 2]);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("aborts the run after 30s with no subscriber", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const registry = new RunRegistry();
    let signal: AbortSignal | undefined;
    const run = registry.start((s) => {
      signal = s;
      // eslint-disable-next-line require-yield
      return (async function* () {
        await new Promise<void>((resolve) => s.addEventListener("abort", () => resolve()));
      })();
    }, VERSION_ID);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(signal?.aborted).toBe(true);
    expect(run.signal.aborted).toBe(true);
    expect(String(warn.mock.calls[0]?.[0])).toContain("no subscriber");
  });

  it("refuses a run past maxOpenRuns and accepts again once one finishes", async () => {
    const registry = new RunRegistry({ maxOpenRuns: 2 });
    const first = registry.start(hang, VERSION_ID);
    registry.start(hang, VERSION_ID);
    expect(registry.full).toBe(true);
    const produce = vi.fn(hang);
    expect(() => registry.start(produce, VERSION_ID)).toThrow(TooManyRunsError);
    expect(produce).not.toHaveBeenCalled();

    const done = collect(first);
    first.cancel();
    await done;
    expect(first.finished).toBe(true);
    // The finished run is still kept for replay, but no longer counts.
    expect(registry.get(first.id)).toBe(first);
    expect(registry.openRuns).toBe(1);
    expect(registry.full).toBe(false);
    expect(() => registry.start(hang, VERSION_ID)).not.toThrow();
  });

  it("allows 4 open runs by default", () => {
    const registry = new RunRegistry();
    for (let i = 0; i < 4; i++) registry.start(hang, VERSION_ID);
    expect(() => registry.start(hang, VERSION_ID)).toThrow(TooManyRunsError);
  });

  it("cancels a run that has a subscriber once runTimeoutMs passes, with one final, and frees its slot", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const registry = new RunRegistry({ maxOpenRuns: 1, runTimeoutMs: 1000 });
    const run = registry.start(hang, VERSION_ID);
    const seen: Envelope[] = [];
    run.subscribe(0, (event) => seen.push(event));
    await vi.advanceTimersByTimeAsync(999);
    expect(run.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(run.signal.aborted).toBe(true);
    expect(seen).toEqual([{ id: 1, v: 1, type: "final", status: "error", text: "", agentVersionId: VERSION_ID }]);
    expect(registry.full).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(seen).toHaveLength(1);
  });

  it("ends a run whose stream ignores the cancel, with one final", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = new RunRegistry({ maxOpenRuns: 1, runTimeoutMs: 1000 });
    let release = () => {};
    const run = registry.start(
      () =>
        (async function* () {
          await new Promise<void>((resolve) => (release = resolve));
          yield resultEvent("too late");
        })(),
      VERSION_ID,
    );
    const seen: Envelope[] = [];
    run.subscribe(0, (event) => seen.push(event));
    await vi.advanceTimersByTimeAsync(1000);
    expect(run.finished).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen.map((e) => [e.type, "status" in e ? e.status : undefined])).toEqual([["final", "error"]]);
    expect(registry.full).toBe(false);
    expect(log).toHaveBeenCalled();
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toHaveLength(1);
  });

  it("clears the deadline when a run finishes", async () => {
    vi.useFakeTimers();
    const registry = new RunRegistry({ runTimeoutMs: 1000, ttlMs: 60_000 });
    const run = registry.start(() => stream(resultEvent("x")), VERSION_ID);
    run.subscribe(0, () => {});
    await vi.advanceTimersByTimeAsync(10);
    expect(run.finished).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run.signal.aborted).toBe(false);
  });
});

describe("RunRegistry with a save", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const saves = () => vi.fn<SaveAnswer>(async () => MESSAGE_ID);

  it("finishes and saves with nobody listening", async () => {
    vi.useFakeTimers();
    const save = saves();
    const run = new RunRegistry().start(
      (signal) =>
        (async function* () {
          yield textEvent("Slow ");
          await new Promise((resolve) => setTimeout(resolve, 60_000));
          yield resultEvent(signal.aborted ? "" : "Slow answer", signal.aborted ? "cancelled" : "endTurn");
        })(),
      VERSION_ID,
      save,
    );
    // A reader who leaves must not start the countdown either.
    run.subscribe(0, () => {})();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(run.signal.aborted).toBe(false);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(save).toHaveBeenCalledOnce();
    expect(run.finished).toBe(true);
    expect((await collect(run)).at(-1)).toMatchObject({ status: "complete", text: "Slow answer", messageId: MESSAGE_ID });
  });

  it("still cancels a run over the time limit", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const run = new RunRegistry().start(hang, VERSION_ID, async () => null);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(run.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(run.signal.aborted).toBe(true);
    expect(await collect(run)).toEqual([{ id: 1, v: 1, type: "final", status: "error", text: "", agentVersionId: VERSION_ID }]);
  });

  it("stays open until the save ends, and the time limit doesn't stop a save that has begun", async () => {
    vi.useFakeTimers();
    const registry = new RunRegistry({ maxOpenRuns: 1, runTimeoutMs: 1_000 });
    const run = registry.start(
      () => stream(textEvent("Hi"), resultEvent("Hi")),
      VERSION_ID,
      () => new Promise((resolve) => setTimeout(() => resolve(MESSAGE_ID), 10_000)),
    );
    const seen: Envelope[] = [];
    run.subscribe(0, (event) => seen.push(event));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(seen.map((e) => e.type)).toEqual(["text"]);
    expect(registry.full).toBe(true);
    expect(run.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.at(-1)).toMatchObject({ type: "final", status: "complete", messageId: MESSAGE_ID });
    expect(registry.full).toBe(false);
  });

  it("gives the save what the reader saw, without redacted text", async () => {
    const save = saves();
    const events = [textEvent("The secret"), redactEvent("[removed]"), textEvent(" and more")];
    await collect(new RunRegistry().start(() => stream(...events, resultEvent("", "modelContextWindowExceeded")), VERSION_ID, save));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "incomplete", text: "" }), "[removed] and more", expect.any(String));
  });

  it("names no message when nothing was saved, and keeps the status", async () => {
    const final = (await collect(new RunRegistry().start(() => stream(resultEvent("  ")), VERSION_ID, async () => null))).at(-1);
    expect(final).toMatchObject({ type: "final", status: "complete" });
    expect(final).not.toHaveProperty("messageId");
  });

  it("sends an error final when saving fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = new RunRegistry().start(() => stream(resultEvent("Private answer")), VERSION_ID, async () => {
      throw new Error("disk full");
    });
    expect(await collect(run)).toEqual([{ id: 1, v: 1, type: "final", status: "error", text: "", agentVersionId: VERSION_ID }]);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).toContain(run.id);
    expect(log.mock.calls[0]?.[1]).toMatchObject({ message: "disk full" });
    expect(log.mock.calls.flat().map(String).join()).not.toContain("Private answer");
  });
});

describe("RunRegistry on a real Strands agent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function finish(produce: ReturnType<typeof scriptedRun>) {
    const save = vi.fn<SaveAnswer>(async () => MESSAGE_ID);
    const final = (await collect(new RunRegistry().start(produce, VERSION_ID, save))).at(-1);
    return { final, saved: save.mock.calls[0] };
  }

  it("keeps an answer that hits the token limit, as it was streamed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { final, saved } = await finish(scriptedRun(["A long ", "answer"], "maxTokens"));
    expect(final).toMatchObject({ status: "incomplete", text: "", agentVersionId: VERSION_ID, messageId: MESSAGE_ID });
    expect(saved).toEqual([expect.objectContaining({ status: "incomplete", text: "" }), "A long answer", expect.any(String)]);
    // The SDK's error carries the partial answer, which must not reach the log.
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]).toEqual([expect.stringContaining("token limit")]);
  });

  it("keeps only the redacted text of an answer that hits the token limit", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { saved } = await finish(scriptedRun(["The secret"], "maxTokens", "[removed]"));
    expect(saved).toEqual([expect.objectContaining({ status: "incomplete", text: "" }), "[removed]", expect.any(String)]);
  });

  it.each(["endTurn", "pauseTurn"] as const)("never lets redacted text back in with the result of a model that stops for %s", async (stopReason) => {
    const { final, saved } = await finish(scriptedRun(["The secret"], stopReason, "[removed]"));
    expect(final).toMatchObject({ text: "[removed]", messageId: MESSAGE_ID });
    expect(saved).toEqual([expect.objectContaining({ text: "[removed]" }), "[removed]", expect.any(String)]);
  });

  it("ends the earlier request shape's run as incomplete at the token limit too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const events = await collect(new RunRegistry().start(scriptedRun(["A long ", "answer"], "maxTokens"), VERSION_ID));
    expect(events.map((e) => e.type)).toEqual(["text", "text", "final"]);
    expect(events.at(-1)).toMatchObject({ status: "incomplete", text: "" });
  });

  // How each reason really arrives: as a result, so `toFinalEvent` maps it.
  it.each([
    ["endTurn", "complete", "Some text"],
    ["stopSequence", "complete", "Some text"],
    ["modelContextWindowExceeded", "incomplete", "Some text"],
    ["pauseTurn", "incomplete", "Some text"],
    ["guardrailIntervened", "blocked", ""],
    ["contentFiltered", "blocked", ""],
    ["refusal", "blocked", ""],
  ])("ends a model that stops for %s as %s", async (stopReason, status, text) => {
    const { final } = await finish(scriptedRun(["Some ", "text"], stopReason));
    expect(final).toMatchObject({ status, text });
  });

  it("ends a cancelled agent as cancelled", async () => {
    const run = new RunRegistry().start(scriptedRun(["Some text"], "endTurn"), VERSION_ID, async () => null);
    run.cancel();
    expect((await collect(run)).at(-1)).toMatchObject({ status: "cancelled" });
  });
});
