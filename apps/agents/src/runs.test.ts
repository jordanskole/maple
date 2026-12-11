import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import { AgentRun, RunRegistry, TooManyRunsError, type Envelope } from "./runs.js";

const VERSION_ID = "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7d";

const textEvent = (text: string) =>
  ({
    type: "modelStreamUpdateEvent",
    event: { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text } },
  }) as unknown as AgentStreamEvent;

const resultEvent = (text: string) =>
  ({
    type: "agentResultEvent",
    result: { stopReason: "endTurn", lastMessage: { content: [{ type: "textBlock", text }] } },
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
