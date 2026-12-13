import { afterEach, expect, it, vi } from "vitest";
import { openDuckDb } from "./duckdb";

// Apart from duckdb.test.ts: a module is mocked for a whole file.
vi.mock("@duckdb/duckdb-wasm", () => new Promise(() => {}));

const terminate = vi.fn();
class FakeWorker extends EventTarget {
  terminate = terminate;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("gives up when the library's own code never arrives", async () => {
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("location", new URL("https://maple.example/chat"));
  vi.useFakeTimers();
  const opening = expect(openDuckDb()).rejects.toThrow("DuckDB took too long to start");
  await vi.advanceTimersByTimeAsync(3 * 60_000);
  await opening;
  expect(terminate).toHaveBeenCalled();
});
