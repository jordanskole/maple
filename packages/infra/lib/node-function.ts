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
