import durableExecution from "@aws/durable-execution-sdk-js-eslint-plugin";
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const UNTYPED =
  "Give this a type. Parse data we do not control with a Zod schema where it arrives (.claude/rules/workflow.md).";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.output/**",
      "**/.tanstack/**",
      "**/node_modules/**",
      "**/routeTree.gen.ts",
      "**/src/generated/**",
      "**/prisma/migrations/**",
      ".agents/**",
      ".superpowers/**",
      "**/cdk.out*/**",
      "apps/durable-functions/test/lint/*.fixture.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Types at the seams: no new `unknown` (explicit `any` is already an error above).
    // Error callbacks and catch clauses are allowed, because JavaScript can throw
    // anything. Older uses are recorded in each workspace's eslint-suppressions.json.
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}", "**/test/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "TSUnknownKeyword" +
            ":not(CallExpression[callee.property.name='catch'] > :function > Identifier.params > TSTypeAnnotation > TSUnknownKeyword)" +
            ":not(CatchClause > Identifier.param > TSTypeAnnotation > TSUnknownKeyword)",
          message: UNTYPED,
        },
        {
          selector: "CallExpression[callee.object.name='z'][callee.property.name=/^(unknown|any)$/]",
          message: UNTYPED,
        },
        {
          // Under another name, the selector above would miss it.
          selector:
            "ImportDeclaration[source.value=/^zod/] > :matches(ImportNamespaceSpecifier, ImportDefaultSpecifier, ImportSpecifier[imported.name='z'])[local.name!='z'], " +
            "ImportDeclaration[source.value=/^zod/] > ImportSpecifier[imported.name=/^(unknown|any)$/]",
          message: 'Import Zod as `z`: `import { z } from "zod"`.',
        },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    // @maple/team is React hooks for the web app, with no components of its own to refresh.
    files: ["packages/team/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // @maple/connected-apps is React hooks for any screen (web, mobile, a kiosk): no browser globals.
    files: ["packages/connected-apps/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // @maple/calendar is React hooks for any screen (web, mobile, a kiosk): no browser globals.
    files: ["packages/calendar/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // TanStack route files export a `Route` object alongside their components.
    files: ["apps/web/app/routes/**/*.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    // ADR 0001's seam: only the AWS durable adapter imports the durable SDK.
    files: ["apps/durable-functions/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@aws/durable-execution-sdk-js", "@aws/durable-execution-sdk-js-*"],
              message: "Only src/adapters/aws-durable may import the durable SDK (ADR 0001 seam).",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "apps/durable-functions/src/adapters/aws-durable/**/*.ts",
      "apps/durable-functions/test/local-runner/**/*.ts",
      "apps/durable-functions/test/cloud/**/*.ts",
    ],
    rules: { "no-restricted-imports": "off" },
  },
  {
    // Replay rules apply to code that runs inside a durable execution.
    files: [
      "apps/durable-functions/src/reactor.ts",
      "apps/durable-functions/src/dispatcher.ts",
      "apps/durable-functions/src/adapters/aws-durable/**/*.ts",
    ],
    ignores: ["**/*.test.ts"],
    ...durableExecution.configs["flat/recommended"],
  },
);
