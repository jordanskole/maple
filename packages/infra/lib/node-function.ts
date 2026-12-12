import { readFileSync } from "node:fs";
import path from "node:path";
import type { Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { OutputFormat, type NodejsFunctionProps } from "aws-cdk-lib/aws-lambda-nodejs";

export const repoRoot = path.resolve(import.meta.dirname, "../../..");

/** Shared by every stack's Node functions: ESM on Node 24, arm64, bundled from the repo root (Prisma needs `require`). */
export const nodeFunctionDefaults = {
  projectRoot: repoRoot,
  depsLockFilePath: path.join(repoRoot, "package-lock.json"),
  runtime: lambda.Runtime.NODEJS_24_X,
  architecture: lambda.Architecture.ARM_64,
  bundling: {
    format: OutputFormat.ESM,
    target: "node24",
    mainFields: ["module", "main"],
    banner: "import { createRequire as __mapleCreateRequire } from 'node:module'; const require = __mapleCreateRequire(import.meta.url);",
    externalModules: [],
  },
} satisfies NodejsFunctionProps;

const datasetsPackage = JSON.parse(readFileSync(path.join(repoRoot, "packages/datasets/package.json"), "utf8")) as {
  dependencies: Record<string, string>;
};
const DUCKDB = "@duckdb/node-api";

/**
 * Bundling for a function that uses `@maple/datasets`. DuckDB is a native library, so esbuild leaves it out and npm
 * installs the build for Lambda's platform beside the bundle, whatever machine this runs on. It adds about 100 MB
 * (Lambda's limit is 250 MB): only the reactor, the run log's function and the chat's use this.
 */
export const duckDbBundling = {
  ...nodeFunctionDefaults.bundling,
  externalModules: [DUCKDB, "@duckdb/node-bindings*"],
  commandHooks: {
    beforeBundling: () => [],
    beforeInstall: () => [],
    afterBundling: (_inputDir: string, outputDir: string) => [
      // Its own package.json, so npm installs here and not in the repo's workspace.
      `echo '{"private":true}' > "${outputDir}/package.json"`,
      `npm install --prefix "${outputDir}" --workspaces=false --no-audit --no-fund --os=linux --cpu=arm64 --libc=glibc --save-exact ${DUCKDB}@${datasetsPackage.dependencies[DUCKDB]}`,
    ],
  },
} satisfies NodejsFunctionProps["bundling"];

/** Where the run log's files are in the datasets bucket. `@maple/datasets` decides; a test checks that this matches. */
export const RUN_RECORDS_PREFIX = "automation-run-events/";

/** Where the chat's files are in the datasets bucket. `@maple/datasets` decides; a test checks that this matches. */
export const CHAT_EVENTS_PREFIX = "chat-events/";

/** The SecureString parameter holding the Neon pooled connection string. Written by `deploy:secrets`, never by CDK. */
export const DATABASE_URL_PARAMETER = "/maple/runner/database-url";

/** The SecureString parameter holding the Neon direct connection string, for migrations in the deploy workflow. Written by `deploy:secrets`, never by CDK. */
export const MIGRATE_DATABASE_URL_PARAMETER = "/maple/deploy/migrate-database-url";

/** Read access to one SecureString parameter (and decryption through SSM only). */
export function readParameterStatements(stack: Stack, name: string): iam.PolicyStatement[] {
  const parameterArn = stack.formatArn({
    service: "ssm",
    resource: "parameter",
    resourceName: name.slice(1),
  });
  return [
    new iam.PolicyStatement({ actions: ["ssm:GetParameter"], resources: [parameterArn] }),
    new iam.PolicyStatement({
      actions: ["kms:Decrypt"],
      resources: ["*"],
      conditions: { StringEquals: { "kms:ViaService": `ssm.${stack.region}.amazonaws.com` } },
    }),
  ];
}

/** Read access to DATABASE_URL_PARAMETER (and decryption through SSM only). */
export function readDatabaseUrlStatements(stack: Stack): iam.PolicyStatement[] {
  return readParameterStatements(stack, DATABASE_URL_PARAMETER);
}
