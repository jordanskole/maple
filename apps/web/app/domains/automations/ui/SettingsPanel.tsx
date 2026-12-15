import { Button, CloseButton, Drawer, Portal, Stack, Text } from "@chakra-ui/react";
import { registries } from "@maple/library";
import { labelOf } from "../hooks/describe";
import { schemaFor, type CardId, type DraftStep } from "../hooks/useAutomationDraft";
import type { SettingsValues } from "../hooks/settingsFields";
import SettingsForm from "./SettingsForm";

/** The settings of one card. Changes apply as they are made, so closing it loses nothing. */
export default function SettingsPanel({
  card,
  step,
  onChange,
  onClose,
  onRemove,
  onChangeTrigger,
}: {
  card: CardId;
  step: DraftStep;
  onChange: (values: SettingsValues) => void;
  onClose: () => void;
  onRemove: () => void;
  onChangeTrigger: () => void;
}) {
  const { type, values } = step;
  const isTrigger = card === "trigger";
  const description = (isTrigger ? registries.events : registries.actions).get(type)?.description;

  return (
    <Drawer.Root open onOpenChange={({ open }) => !open && onClose()} placement="end">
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
              <SettingsForm schema={schemaFor(card, type)} values={values} onChange={onChange} />
            </Drawer.Body>
            <Drawer.Footer justifyContent="space-between">
              {isTrigger ? (
                <Button variant="outline" onClick={onChangeTrigger}>
                  Change trigger
                </Button>
              ) : (
                <Button variant="outline" colorPalette="red" onClick={onRemove}>
                  Remove action
                </Button>
              )}
              <Button onClick={onClose}>Done</Button>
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
