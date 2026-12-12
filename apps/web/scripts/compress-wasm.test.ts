import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { compressWasm } from "./compress-wasm.mjs";

const folders: string[] = [];
function folder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maple-wasm-test-"));
  folders.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("compressWasm", () => {
  it("writes each wasm file under the same name, and it decompresses to the same bytes", () => {
    const client = folder();
    const out = path.join(folder(), "client-br");
    fs.mkdirSync(path.join(client, "assets"));
    const bytes = Buffer.alloc(50_000, 7);
    fs.writeFileSync(path.join(client, "assets/duck-abc.wasm"), bytes);
    compressWasm(client, out);
    const copy = fs.readFileSync(path.join(out, "assets/duck-abc.wasm"));
    expect(copy.length).toBeLessThan(bytes.length);
    expect(brotliDecompressSync(copy).equals(bytes)).toBe(true);
  });

  it("ignores other files", () => {
    const client = folder();
    const out = path.join(folder(), "client-br");
    fs.mkdirSync(path.join(client, "assets"));
    fs.writeFileSync(path.join(client, "assets/app-abc.js"), "1");
    fs.writeFileSync(path.join(client, "_shell.html"), "<html></html>");
    compressWasm(client, out);
    expect(fs.readdirSync(out, { recursive: true })).toEqual(["assets"]);
  });

  it("leaves an empty assets folder when there is no wasm", () => {
    const client = folder();
    const out = path.join(folder(), "client-br");
    compressWasm(client, out);
    expect(fs.readdirSync(path.join(out, "assets"))).toEqual([]);
  });

  it("clears the output first, so a stale file is never uploaded", () => {
    const client = folder();
    const out = path.join(folder(), "client-br");
    fs.mkdirSync(path.join(out, "assets"), { recursive: true });
    fs.writeFileSync(path.join(out, "assets/old-abc.wasm"), "stale");
    compressWasm(client, out);
    expect(fs.readdirSync(path.join(out, "assets"))).toEqual([]);
  });
});
