import { assign, setup } from "xstate";
import type { AutomationAction, AutomationConfig } from "./definition.js";

export type TriggerEvent = { type: string; id: string; payload: unknown };

export type AutomationMachineEvent =
  | { type: "trigger.received"; event: TriggerEvent }
  | { type: "action.completed" }
  | { type: "action.failed"; error: string };

export type AutomationMachineContext = { trigger: TriggerEvent | null; error: string | null };

/**
 * The static engine template: every guard and action a generated machine may use.
 * Topology comes from `createMachineConfig`, never from here.
 */
export const automationMachineTemplate = setup({
  types: {
    context: {} as AutomationMachineContext,
    events: {} as AutomationMachineEvent,
  },
  actions: {
    recordTrigger: assign({
      trigger: ({ event }) => (event.type === "trigger.received" ? event.event : null),
    }),
    recordError: assign({
      error: ({ event }) => (event.type === "action.failed" ? event.error : null),
    }),
  },
});

type MachineConfig = Parameters<typeof automationMachineTemplate.createMachine>[0];

const actionState = (index: number) => `action_${index}`;

function sortedActions(config: AutomationConfig): AutomationAction[] {
  return [...config.actions].sort((a, b) => a.order - b.order).map((entry) => entry.action);
}

/**
 * Topology: `idle → action_0 → … → action_{n-1} → done`, advancing on `action.completed`.
 * Any action state goes to `failed` on `action.failed`, keeping the error in context.
 */
export function createMachineConfig(config: AutomationConfig): MachineConfig {
  const actions = sortedActions(config);
  const states: NonNullable<MachineConfig["states"]> = {
    idle: {
      on: {
        "trigger.received": {
          target: actions.length > 0 ? actionState(0) : "done",
          actions: "recordTrigger",
        },
      },
    },
  };
  actions.forEach((_action, index) => {
    states[actionState(index)] = {
      on: {
        "action.completed": { target: index + 1 < actions.length ? actionState(index + 1) : "done" },
        "action.failed": { target: "failed", actions: "recordError" },
      },
    };
  });
  states.done = { type: "final" };
  states.failed = { type: "final" };

  return {
    id: "automation",
    initial: "idle",
    context: { trigger: null, error: null },
    states,
  };
}

export function createAutomationMachine(config: AutomationConfig) {
  return automationMachineTemplate.createMachine(createMachineConfig(config));
}

/** The action a state stands for, or null for `idle`, `done`, `failed`, or an out-of-range state. */
export function getActionForState(stateName: string, config: AutomationConfig): AutomationAction | null {
  const match = /^action_(\d+)$/.exec(stateName);
  if (!match) return null;
  return sortedActions(config)[Number(match[1])] ?? null;
}
