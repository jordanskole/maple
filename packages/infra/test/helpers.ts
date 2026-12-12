import { App } from "aws-cdk-lib";
import type { Template } from "aws-cdk-lib/assertions";

/** An app that skips bundling the functions: these tests read templates, and the DuckDB bundle needs the network. */
export const unbundledApp = (): App => new App({ context: { "aws:cdk:bundling-stacks": [] } });

type Statement = { Action: string | string[]; Resource: unknown; Condition?: unknown };

/** What the role policies of the construct named `name` allow. */
export function statementsFor(template: Template, name: string): Array<{ actions: string[]; resource: unknown; condition?: unknown }> {
  return Object.entries(template.findResources("AWS::IAM::Policy"))
    .filter(([id]) => id.startsWith(name))
    .flatMap(([, policy]) => policy.Properties.PolicyDocument.Statement as Statement[])
    .map(({ Action, Resource, Condition }) => ({ actions: [Action].flat(), resource: Resource, ...(Condition ? { condition: Condition } : {}) }));
}
