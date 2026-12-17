import { registries } from "@maple/library";
import { validateAutomationConfig, type AutomationValidation } from "@maple/schema";
import { useCallback, useMemo, useState } from "react";
import type { z } from "zod";
import { settingsProblems, startingValues, type SettingsValues } from "./settingsFields.js";

/** One step on the canvas: the trigger, or an action. */
export type DraftStep = { type: string; values: SettingsValues };
/** Which card: the trigger, or the action at this place. */
export type CardId = "trigger" | number;

export type AutomationDraft = {
  name: string;
  setName: (value: string) => void;
  trigger: DraftStep | null;
  setTrigger: (type: string) => void;
  actions: DraftStep[];
  addAction: (type: string) => void;
  removeAction: (index: number) => void;
  setValues: (card: CardId, values: SettingsValues) => void;
  validation: AutomationValidation;
  canSave: boolean;
};

/** What a person fills in for this trigger or action; undefined when there is nothing to fill in. */
export function schemaFor(card: CardId, type: string): z.ZodType | undefined {
  return card === "trigger" ? registries.events.get(type)?.settings : registries.actions.get(type)?.params;
}

/** What is wrong with a step's settings, by setting. */
export function problemsOf(card: CardId, step: DraftStep): Record<string, string> {
  const schema = schemaFor(card, step.type);
  return schema ? settingsProblems(schema, step.values) : {};
}

function newStep(card: CardId, type: string): DraftStep {
  const schema = schemaFor(card, type);
  return { type, values: schema ? startingValues(schema) : {} };
}

/** The automation being built on the canvas, checked against the registries on every change. */
export function useAutomationDraft(): AutomationDraft {
  const [name, setName] = useState("");
  const [trigger, setTriggerStep] = useState<DraftStep | null>(null);
  const [actions, setActions] = useState<DraftStep[]>([]);

  const setTrigger = useCallback((type: string) => setTriggerStep(newStep("trigger", type)), []);
  const addAction = useCallback((type: string) => setActions((previous) => [...previous, newStep(previous.length, type)]), []);
  const removeAction = useCallback((index: number) => setActions((previous) => previous.filter((_, i) => i !== index)), []);
  const setValues = useCallback((card: CardId, values: SettingsValues) => {
    if (card === "trigger") setTriggerStep((previous) => previous && { ...previous, values });
    else setActions((previous) => previous.map((step, i) => (i === card ? { ...step, values } : step)));
  }, []);

  const validation = useMemo(
    () =>
      validateAutomationConfig(
        {
          trigger: { ...trigger?.values, eventType: trigger?.type ?? "" },
          actions: actions.map(({ type, values }, order) => ({ order, action: { ...values, type } })),
        },
        registries,
      ),
    [trigger, actions],
  );

  return {
    name,
    setName,
    trigger,
    setTrigger,
    actions,
    addAction,
    removeAction,
    setValues,
    validation,
    canSave: name.trim() !== "" && validation.ok,
  };
}
