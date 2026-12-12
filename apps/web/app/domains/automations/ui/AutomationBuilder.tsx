import { Box, Button, Field, Input, Stack, Text } from "@chakra-ui/react";
import { registries } from "@maple/library";
import { PERMISSIONS } from "@maple/schema";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { RequirePermission } from "~/domains/identity";
import { toaster } from "~/lib/toaster";
import { createAutomation } from "../api/createAutomation";
import { useAutomationDraft } from "../hooks/useAutomationDraft";
import AutomationCanvas from "./AutomationCanvas";
import PickerPanel, { type PickerEntry } from "./PickerPanel";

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

  async function save() {
    if (!draft.validation.ok) return;
    try {
      await createAutomation({ name: draft.name.trim(), config: draft.validation.config });
    } catch (error) {
      toaster.create({
        type: "error",
        title: "Couldn't save the automation",
        description: error instanceof Error ? error.message : String(error),
      });
    }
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
        <Button onClick={save} disabled={!draft.canSave}>
          Save
        </Button>
      </Stack>
      {triggerEntries.length === 0 && actionEntries.length === 0 && (
        <Text px="4" py="2" fontSize="sm" color="fg.muted" borderBottomWidth="1px">
          No triggers or actions are defined yet, so nothing can be saved.
        </Text>
      )}
      <Box flex="1" minH="0">
        <AutomationCanvas
          triggerEventType={draft.triggerEventType}
          actions={draft.actions}
          onPickTrigger={() => setPicker("trigger")}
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
        }}
      />
    </Stack>
  );
}
