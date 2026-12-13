import { z } from "zod";

export type ChangedFile = {
  path: string;
  status: string;
  /** Lines added plus removed. */
  changes: number;
  /** Missing for a binary file, a pure rename, or a diff GitHub finds too big to show. */
  patch?: string;
  /** The whole file at the PR's head. Missing when it was deleted, has no patch or could not be fetched. */
  text?: string;
};

/** `truncated`: GitHub listed only the first 300 files. */
export type PullRequest = { files: ChangedFile[]; truncated: boolean };

export type PullRequestRef = { repo: string; base: string; head: string; token: string };

const API = "https://api.github.com";
const MAX_LISTED_FILES = 300;

/** Nobody reviews these. publish-review.yml leaves out the same paths. */
const GENERATED = /(^|\/)package-lock\.json$|\.gen\.tsx?$|(^|\/)src\/generated\//;

const CompareSchema = z.object({
  files: z.array(
    z.object({
      filename: z.string(),
      status: z.string(),
      changes: z.number(),
      patch: z.string().optional(),
    }),
  ),
});

/**
 * Reads a pull request as data, through GitHub's API: nothing of it is checked out.
 * It compares two fixed commits, so a push in the meantime cannot mix versions.
 */
export async function readPullRequest(ref: PullRequestRef, fetcher: typeof fetch = fetch): Promise<PullRequest> {
  const get = async (path: string, accept: string) => {
    const response = await fetcher(`${API}${path}`, {
      headers: { accept, authorization: `Bearer ${ref.token}`, "x-github-api-version": "2022-11-28" },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
    return response;
  };

  const compare = await get(`/repos/${ref.repo}/compare/${ref.base}...${ref.head}`, "application/vnd.github+json");
  const listed = CompareSchema.parse(await compare.json()).files;

  const files: ChangedFile[] = [];
  for (const { filename, status, changes, patch } of listed) {
    if (GENERATED.test(filename)) continue;
    const file: ChangedFile = { path: filename, status, changes, patch };
    if (patch !== undefined && status !== "removed") {
      const encoded = filename.split("/").map(encodeURIComponent).join("/");
      // The diff alone can still be reviewed, so one failed fetch does not cost the whole review.
      file.text = await get(`/repos/${ref.repo}/contents/${encoded}?ref=${ref.head}`, "application/vnd.github.raw+json")
        .then((contents) => contents.text())
        .catch((error: unknown) => {
          console.warn(`Only the diff is reviewed: ${String(error)}`);
          return undefined;
        });
    }
    files.push(file);
  }
  return { files, truncated: listed.length >= MAX_LISTED_FILES };
}
