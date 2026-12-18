import { Box, Button, CloseButton, Drawer, Portal, Stack, Text } from "@chakra-ui/react";
import { registries } from "@maple/library";
import { labelOf, schemaFor, type AutomationDraft, type CardId, type DraftStep } from "@maple/automations";
import { useRef, useState } from "react";
import SettingsForm from "./SettingsForm";
import StepNameInput from "./StepNameInput";

/** The settings of one card. Changes apply as they are made, so closing it loses nothing. */
export default function SettingsPanel({
  draft,
  card,
  step: { type, values },
  onClose,
  onChangeTrigger,
}: {
  draft: AutomationDraft;
  card: CardId;
  step: DraftStep;
  onClose: () => void;
  onChangeTrigger: () => void;
}) {
  const isTrigger = card === "trigger";
  const description = (isTrigger ? registries.events : registries.actions).get(type)?.description;
  const name = isTrigger ? "" : (draft.actions[card]?.name ?? "");
  const settings = useRef<HTMLDivElement>(null);
  const [typedName, setTypedName] = useState(name);

  // Only when the person is done with the name: one they pass on the way may be what a placeholder already says.
  function rename() {
    if (!isTrigger) draft.renameAction(card, typedName);
  }
  function close() {
    rename();
    onClose();
  }

  return (
    <Drawer.Root
      open
      onOpenChange={({ open }) => !open && close()}
      placement="end"
      size="md"
      // Past the step's name, which few change, or typing straight away would.
      initialFocusEl={() => settings.current?.querySelector<HTMLElement>(":is(input, select, textarea):enabled") ?? null}
    >
      <Portal>
        <Drawer.Backdrop />
        <Drawer.Positioner>
          <Drawer.Content>
            <Drawer.Header>
              <Stack direction="column" gap="1">
                <Drawer.Title>{labelOf(isTrigger ? "event" : "action", type)}</Drawer.Title>
                <Text fontSize="sm" color="fg.muted">
                  {description}
                </Text>
              </Stack>
            </Drawer.Header>
            <Drawer.Body>
              <Stack direction="column" gap="5">
                {!isTrigger && (
                  <StepNameInput
                    name={name}
                    typed={typedName}
                    others={draft.actions.flatMap((action, index) => (index === card ? [] : [action.name]))}
                    onType={setTypedName}
                    onDone={rename}
                  />
                )}
                <Box ref={settings}>
                  <SettingsForm
                    schema={schemaFor(card, type)}
                    values={values}
                    problems={draft.problemsOf(card)}
                    results={draft.resultsOf(card)}
                    onChange={(next) => draft.setValues(card, next)}
                  />
                </Box>
              </Stack>
            </Drawer.Body>
            <Drawer.Footer justifyContent="space-between">
              {isTrigger ? (
                <Button variant="outline" onClick={onChangeTrigger}>
                  Change trigger
                </Button>
              ) : (
                <Button
                  variant="outline"
                  colorPalette="red"
                  onClick={() => {
                    draft.removeAction(card);
                    onClose();
                  }}
                >
                  Remove action
                </Button>
              )}
              <Button onClick={close}>Done</Button>
            </Drawer.Footer>
            <Drawer.CloseTrigger asChild>
              <CloseButton size="sm" />
            </Drawer.CloseTrigger>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  );
}
