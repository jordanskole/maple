import { registries } from "@maple/library";
import { availableResults, validateAutomationConfig, type AutomationValidation, type AvailableResults } from "@maple/schema";
import { useCallback, useMemo, useState } from "react";
import { schemaFor, stepProblems, type CardId, type DraftAction, type DraftStep } from "./draft.js";
import { startingValues, type SettingsProblem, type SettingsValues } from "./settingsFields.js";
import { defaultStepName, renameStep } from "./stepNames.js";

export type AutomationDraft = {
  name: string;
  setName: (value: string) => void;
  trigger: DraftStep | null;
  setTrigger: (type: string) => void;
  actions: DraftAction[];
  addAction: (type: string) => void;
  removeAction: (index: number) => void;
  /** Also rewrites later steps' placeholders. Does nothing when the step can't have the name (`stepNameProblem`). */
  renameAction: (index: number, name: string) => void;
  setValues: (card: CardId, values: SettingsValues) => void;
  /** What this step's placeholders may use: the trigger, and the steps before it. */
  resultsOf: (card: CardId) => AvailableResults;
  problemsOf: (card: CardId) => SettingsProblem[];
  validation: AutomationValidation;
  canSave: boolean;
};

function newStep(card: CardId, type: string): DraftStep {
  const schema = schemaFor(card, type);
  return { type, values: schema ? startingValues(schema) : {} };
}

/** The automation being built on the canvas, checked against the registries on every change. */
export function useAutomationDraft(): AutomationDraft {
  const [name, setName] = useState("");
  const [trigger, setTriggerStep] = useState<DraftStep | null>(null);
  const [actions, setActions] = useState<DraftAction[]>([]);

  const setTrigger = useCallback((type: string) => setTriggerStep(newStep("trigger", type)), []);
  const addAction = useCallback((type: string) => {
    setActions((previous) => [...previous, { name: defaultStepName(type, previous.map((step) => step.name)), ...newStep(previous.length, type) }]);
  }, []);
  const removeAction = useCallback((index: number) => setActions((previous) => previous.filter((_, i) => i !== index)), []);
  const renameAction = useCallback((index: number, to: string) => setActions((previous) => renameStep(previous, index, to)), []);
  const setValues = useCallback((card: CardId, values: SettingsValues) => {
    if (card === "trigger") setTriggerStep((previous) => previous && { ...previous, values });
    else setActions((previous) => previous.map((step, i) => (i === card ? { ...step, values } : step)));
  }, []);

  const config = useMemo(
    () => ({
      trigger: { ...trigger?.values, eventType: trigger?.type ?? "" },
      actions: actions.map(({ name, type, values }, order) => ({ order, name, action: { ...values, type } })),
    }),
    [trigger, actions],
  );
  const validation = useMemo(() => validateAutomationConfig(config, registries), [config]);

  const resultsOf = useCallback((card: CardId) => (card === "trigger" ? [] : availableResults(config, registries, card)), [config]);
  const problemsOf = useCallback(
    (card: CardId) => {
      const step = card === "trigger" ? trigger : actions[card];
      if (!step) return [];
      // Without a trigger there is nothing to check its placeholders against. The save check waits for one too.
      return stepProblems(card, step, trigger && card !== "trigger" ? resultsOf(card) : undefined);
    },
    [trigger, actions, resultsOf],
  );

  return {
    name,
    setName,
    trigger,
    setTrigger,
    actions,
    addAction,
    removeAction,
    renameAction,
    setValues,
    resultsOf,
    problemsOf,
    validation,
    canSave: name.trim() !== "" && validation.ok,
  };
}
