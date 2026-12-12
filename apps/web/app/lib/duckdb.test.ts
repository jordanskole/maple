import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** How the library behaves in each test; `instantiate` never settles on its own when a worker breaks. */
const library = vi.hoisted(() => ({ instantiate: (): Promise<null> => Promise.resolve(null), asked: [] as string[] }));
vi.mock("@duckdb/duckdb-wasm", () => ({
  VoidLogger: class {},
  AsyncDuckDB: class {
    instantiate = (url: string) => {
      library.asked.push(url);
      return library.instantiate();
    };
    connect = async () => ({
      prepare: async (sql: string) => ({
        query: async () => {
          library.asked.push(sql);
          return { toArray: () => [] };
        },
        close: async () => {},
      }),
    });
  },
}));

const workers: FakeWorker[] = [];
class FakeWorker extends EventTarget {
  terminate = vi.fn();
  constructor(readonly url: string) {
    super();
    workers.push(this);
  }
}

let openDuckDb: typeof import("./duckdb").openDuckDb;
beforeEach(async () => {
  workers.length = 0;
  library.asked.length = 0;
  library.instantiate = async () => null;
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("location", new URL("https://maple.example/chat"));
  vi.resetModules();
  ({ openDuckDb } = await import("./duckdb"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("starts once per page, from our own site, with extension loading off", async () => {
  const [first, second] = await Promise.all([openDuckDb(), openDuckDb()]);
  expect(first).toBe(second);
  expect(workers).toHaveLength(1);
  expect(new URL(workers[0]!.url).origin).toBe("https://maple.example");
  expect(new URL(library.asked[0]!).origin).toBe("https://maple.example");
  expect(library.asked.slice(1)).toEqual(["SET autoinstall_known_extensions=false", "SET autoload_known_extensions=false"]);
});

it("doesn't keep a failed start", async () => {
  library.instantiate = () => Promise.reject(new Error("no wasm"));
  await expect(openDuckDb()).rejects.toThrow("no wasm");
  expect(workers[0]!.terminate).toHaveBeenCalled();
  library.instantiate = async () => null;
  await expect(openDuckDb()).resolves.toBeDefined();
  expect(workers).toHaveLength(2);
});

it("fails when the worker can't load, which the library never reports", async () => {
  library.instantiate = () => new Promise(() => {});
  const opening = openDuckDb();
  await vi.waitFor(() => expect(library.asked).toHaveLength(1));
  workers[0]!.dispatchEvent(new Event("error"));
  await expect(opening).rejects.toThrow("DuckDB's worker stopped");
});

it("gives up on a download that never ends", async () => {
  await import("@duckdb/duckdb-wasm");
  vi.useFakeTimers();
  library.instantiate = () => new Promise(() => {});
  const opening = expect(openDuckDb()).rejects.toThrow("DuckDB took too long to start");
  await vi.advanceTimersByTimeAsync(3 * 60_000);
  await opening;
});
