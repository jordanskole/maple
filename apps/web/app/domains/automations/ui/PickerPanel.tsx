import { Button, CloseButton, Drawer, Portal, Stack, Text } from "@chakra-ui/react";

export type PickerEntry = { type: string; label: string; description: string };

export default function PickerPanel({
  title,
  emptyText,
  entries,
  open,
  onClose,
  onPick,
}: {
  title: string;
  emptyText: string;
  entries: PickerEntry[];
  open: boolean;
  onClose: () => void;
  onPick: (type: string) => void;
}) {
  return (
    <Drawer.Root open={open} onOpenChange={(details) => !details.open && onClose()} placement="end">
      <Portal>
        <Drawer.Backdrop />
        <Drawer.Positioner>
          <Drawer.Content>
            <Drawer.Header>
              <Drawer.Title>{title}</Drawer.Title>
            </Drawer.Header>
            <Drawer.Body>
              {entries.length === 0 ? (
                <Text color="fg.muted">{emptyText}</Text>
              ) : (
                <Stack direction="column" gap="2">
                  {entries.map((entry) => (
                    <Button
                      key={entry.type}
                      variant="outline"
                      h="auto"
                      py="2"
                      justifyContent="flex-start"
                      onClick={() => onPick(entry.type)}
                    >
                      <Stack direction="column" gap="0" align="flex-start">
                        <Text fontWeight="medium">{entry.label}</Text>
                        <Text fontSize="xs" color="fg.muted" whiteSpace="normal" textAlign="start">
                          {entry.description}
                        </Text>
                      </Stack>
                    </Button>
                  ))}
                </Stack>
              )}
            </Drawer.Body>
            <Drawer.CloseTrigger asChild>
              <CloseButton size="sm" />
            </Drawer.CloseTrigger>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  );
}
