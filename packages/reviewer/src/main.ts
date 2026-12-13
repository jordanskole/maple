import { fileURLToPath } from "node:url";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { ask } from "./ask.js";
import { readPullRequest } from "./pull-request.js";
import { buildRequest } from "./request.js";
import { readRules } from "./rules.js";

// 64 characters in a SHA-256 repository, which this one is.
const Sha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const env = z
  .object({
    REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
    BASE_SHA: Sha,
    HEAD_SHA: Sha,
    GH_TOKEN: z.string().min(1),
    MODEL: z.string().min(1),
  })
  .parse(process.env);

const root = fileURLToPath(new URL("../../..", import.meta.url));
const pr = await readPullRequest({ repo: env.REPO, base: env.BASE_SHA, head: env.HEAD_SHA, token: env.GH_TOKEN });
const rules = await readRules(
  root,
  pr.files.map((file) => file.path),
);
const request = buildRequest(pr, rules);
const { report, usage } = await ask(new BedrockRuntimeClient(), env.MODEL, request);

// stdout carries the result and nothing else: bedrock-review.yml passes it on as it is.
console.error(`Tokens used: ${JSON.stringify(usage)}`);
console.log(JSON.stringify({ report, unreadFiles: request.unreadFiles }));
