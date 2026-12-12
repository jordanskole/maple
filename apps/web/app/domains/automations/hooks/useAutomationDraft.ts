import { registries } from "@maple/library";
import { validateAutomationConfig, type AutomationValidation } from "@maple/schema";
import { useCallback, useMemo, useState } from "react";

export type DraftAction = { order: number; action: { type: string } & Record<string, unknown> };

export type AutomationDraft = {
  name: string;
  setName: (value: string) => void;
  triggerEventType: string | null;
  setTrigger: (type: string) => void;
  actions: DraftAction[];
  addAction: (type: string) => void;
  validation: AutomationValidation;
  canSave: boolean;
};

/** The automation being built on the canvas, checked against the registries on every change. */
export function useAutomationDraft(): AutomationDraft {
  const [name, setName] = useState("");
  const [triggerEventType, setTrigger] = useState<string | null>(null);
  const [actions, setActions] = useState<DraftAction[]>([]);

  const addAction = useCallback((type: string) => {
    setActions((previous) => [...previous, { order: previous.length, action: { type } }]);
  }, []);

  const validation = useMemo(
    () => validateAutomationConfig({ trigger: { eventType: triggerEventType ?? "" }, actions }, registries),
    [triggerEventType, actions],
  );

  return {
    name,
    setName,
    triggerEventType,
    setTrigger,
    actions,
    addAction,
    validation,
    canSave: name.trim() !== "" && validation.ok,
  };
}
