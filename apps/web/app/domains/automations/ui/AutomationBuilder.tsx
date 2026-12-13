import { Box, Button, Field, Input, Stack } from "@chakra-ui/react";
import { registries } from "@maple/library";
import { PERMISSIONS } from "@maple/schema";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { RequirePermission } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { useSaveAutomation } from "../hooks/mutations";
import { useAutomationDraft, type CardId } from "../hooks/useAutomationDraft";
import AutomationCanvas from "./AutomationCanvas";
import PickerPanel, { type PickerEntry } from "./PickerPanel";
import SettingsPanel from "./SettingsPanel";

const triggerEntries: PickerEntry[] = [...registries.events.values()].map(({ type, description }) => ({ type, description }));
const actionEntries: PickerEntry[] = [...registries.actions.values()].map(({ type, description }) => ({ type, description }));

export default function AutomationBuilder() {
  return (
    <RequirePermission permission={PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD}>
      <Builder />
    </RequirePermission>
  );
}

function Builder() {
  const draft = useAutomationDraft();
  const [picker, setPicker] = useState<"trigger" | "action" | null>(null);
  /** The card whose settings are open. */
  const [card, setCard] = useState<CardId | null>(null);
  const step = card === null ? null : card === "trigger" ? draft.trigger : draft.actions[card];

  const navigate = useNavigate();
  const saving = useSaveAutomation(({ id }) => navigate({ to: "/automations/$id", params: { id } }));

  function save() {
    if (draft.validation.ok) saving.send({ name: draft.name.trim(), config: draft.validation.config });
  }

  return (
    <Stack direction="column" h="full" gap="0">
      <Stack direction="row" gap="3" align="flex-end" p="4" borderBottomWidth="1px">
        <Field.Root maxW="sm">
          <Field.Label>Name</Field.Label>
          <Input value={draft.name} onChange={(event) => draft.setName(event.target.value)} placeholder="New automation" />
        </Field.Root>
        <Box flex="1" />
        <Button asChild variant="ghost">
          <Link to="/automations">Cancel</Link>
        </Button>
        <Button onClick={save} loading={saving.isPending} disabled={!draft.canSave}>
          {saving.maybeSaved ? "Save again" : "Save"}
        </Button>
      </Stack>
      {saving.maybeSaved && (
        <ErrorAlert message={saving.maybeSaved.message} detail="It may have been saved. Check the list before you save again, or you may get two.">
          {/* A new tab, because leaving this page loses the draft. */}
          <Button asChild size="sm" variant="outline">
            <Link to="/automations" target="_blank">
              Open the list
            </Link>
          </Button>
        </ErrorAlert>
      )}
      <Box flex="1" minH="0">
        <AutomationCanvas
          trigger={draft.trigger}
          actions={draft.actions}
          onOpen={(id) => (id === "trigger" && !draft.trigger ? setPicker("trigger") : setCard(id))}
          onAddAction={() => setPicker("action")}
        />
      </Box>
      <PickerPanel
        title="Choose a trigger"
        emptyText="No triggers defined yet"
        entries={triggerEntries}
        open={picker === "trigger"}
        onClose={() => setPicker(null)}
        onPick={(type) => {
          draft.setTrigger(type);
          setPicker(null);
          setCard("trigger");
        }}
      />
      <PickerPanel
        title="Add an action"
        emptyText="No actions defined yet"
        entries={actionEntries}
        open={picker === "action"}
        onClose={() => setPicker(null)}
        onPick={(type) => {
          draft.addAction(type);
          setPicker(null);
          setCard(draft.actions.length);
        }}
      />
      {card !== null && step && (
        <SettingsPanel
          key={card}
          card={card}
          step={step}
          onChange={(values) => draft.setValues(card, values)}
          onClose={() => setCard(null)}
          onRemove={() => {
            if (card !== "trigger") draft.removeAction(card);
            setCard(null);
          }}
          onChangeTrigger={() => {
            setCard(null);
            setPicker("trigger");
          }}
        />
      )}
    </Stack>
  );
}
