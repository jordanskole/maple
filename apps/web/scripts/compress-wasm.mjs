// CloudFront compresses only files up to 10 MB, and DuckDB's wasm is 36 MB. So the build compresses it, and the
// deployment uploads the copies with `Content-Encoding: br`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

/** Writes a Brotli copy of each `<clientDir>/assets/*.wasm` to `<outDir>/assets/`, under the same name. */
export function compressWasm(clientDir, outDir) {
  // Cleared first, so a file from an earlier build is never uploaded.
  fs.rmSync(outDir, { recursive: true, force: true });
  const outAssets = path.join(outDir, "assets");
  fs.mkdirSync(outAssets, { recursive: true });
  const assets = path.join(clientDir, "assets");
  if (!fs.existsSync(assets)) return;
  for (const name of fs.readdirSync(assets).filter((file) => file.endsWith(".wasm"))) {
    const bytes = fs.readFileSync(path.join(assets, name));
    const compressed = brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
    });
    fs.writeFileSync(path.join(outAssets, name), compressed);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(import.meta.dirname, "../dist");
  compressWasm(path.join(dist, "client"), path.join(dist, "client-br"));
}
