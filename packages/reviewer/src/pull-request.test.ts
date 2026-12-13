import { describe, expect, it, vi } from "vitest";
import { readPullRequest } from "./pull-request.js";

const ref = { repo: "o/r", base: "BASE", head: "HEAD", token: "TOKEN" };
const COMPARE = "https://api.github.com/repos/o/r/compare/BASE...HEAD";

type Listed = { filename: string; status: string; changes: number; patch?: string };
const modified = (filename: string): Listed => ({ filename, status: "modified", changes: 2, patch: `patch of ${filename}` });

/** Answers the compare request with `files`, and every file request with its own URL's path. */
function github(files: Listed[]) {
  const requests: { url: string; headers: Headers }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, headers: new Headers(init?.headers) });
    return url === COMPARE ? Response.json({ files }) : new Response(`text of ${new URL(url).pathname}`);
  };
  return { fetcher, requests };
}

describe("readPullRequest", () => {
  it("compares the two commits it was given", async () => {
    const { fetcher, requests } = github([modified("src/a.ts")]);
    const { files } = await readPullRequest(ref, fetcher);
    expect(requests[0]?.url).toBe(COMPARE);
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer TOKEN");
    expect(files[0]).toMatchObject({ path: "src/a.ts", status: "modified", changes: 2, patch: "patch of src/a.ts" });
  });

  it("reads each changed file at the head commit", async () => {
    const { fetcher, requests } = github([modified("src/a.ts")]);
    const { files } = await readPullRequest(ref, fetcher);
    expect(requests[1]?.url).toBe("https://api.github.com/repos/o/r/contents/src/a.ts?ref=HEAD");
    expect(requests[1]?.headers.get("accept")).toBe("application/vnd.github.raw+json");
    expect(files[0]?.text).toBe("text of /repos/o/r/contents/src/a.ts");
  });

  it("fetches paths with special characters", async () => {
    const { fetcher, requests } = github([modified("app/routes/a b#$id.tsx")]);
    await readPullRequest(ref, fetcher);
    expect(requests[1]?.url).toBe("https://api.github.com/repos/o/r/contents/app/routes/a%20b%23%24id.tsx?ref=HEAD");
  });

  it("does not fetch a deleted file", async () => {
    const { fetcher, requests } = github([{ ...modified("src/a.ts"), status: "removed" }]);
    const { files } = await readPullRequest(ref, fetcher);
    expect(files[0]?.patch).toBe("patch of src/a.ts");
    expect(files[0]?.text).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it("does not fetch a file without a patch", async () => {
    const { fetcher, requests } = github([{ filename: "logo.png", status: "added", changes: 0 }]);
    const { files } = await readPullRequest(ref, fetcher);
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });

  it("keeps the diff of a file it cannot fetch, and says so in the log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetcher } = github([modified("src/a.ts"), modified("src/b.ts")]);
    const { files } = await readPullRequest(ref, async (input, init) =>
      String(input).includes("/contents/src/a.ts") ? new Response("no", { status: 403 }) : fetcher(input, init),
    );
    expect(files[0]).toMatchObject({ path: "src/a.ts", patch: "patch of src/a.ts" });
    expect(files[0]?.text).toBeUndefined();
    expect(files[1]?.text).toBe("text of /repos/o/r/contents/src/b.ts");
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/403.*src\/a\.ts/)]]);
    warn.mockRestore();
  });

  it("leaves out lockfiles and generated files", async () => {
    const generated = ["package-lock.json", "apps/web/app/routeTree.gen.ts", "packages/prisma/src/generated/x.ts"];
    const { fetcher } = github([...generated, "src/a.ts"].map(modified));
    const { files } = await readPullRequest(ref, fetcher);
    expect(files.map((file) => file.path)).toEqual(["src/a.ts"]);
  });

  it.each([
    [299, false],
    [300, true],
  ])("says when GitHub's list is cut short: %i files", async (count, truncated) => {
    // Lockfiles, so that this also checks the count is taken before any are left out.
    const { fetcher } = github(Array.from({ length: count }, (_, i) => modified(`${i}/package-lock.json`)));
    expect((await readPullRequest(ref, fetcher)).truncated).toBe(truncated);
  });

  it("fails when GitHub refuses, without showing the token", async () => {
    const error = await readPullRequest(ref, async () => new Response("no", { status: 403 })).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toMatch(/403.*\/repos\/o\/r\/compare\/BASE\.\.\.HEAD/);
    expect(String(error)).not.toContain("TOKEN");
  });
});
