import { Button, CloseButton, Dialog, Portal, Stack } from "@chakra-ui/react";
import type { FormEvent } from "react";
import ErrorAlert from "./ErrorAlert";

/**
 * The frame of this screen's dialogs: a form with the server's message above it. While a request is under way it can't
 * be closed, because closing would lose a password that is about to arrive. Without `onSubmit` there is only Close.
 */
export default function TeamDialog({
  title,
  message,
  submitLabel,
  destructive = false,
  canSubmit = true,
  pending = false,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  message?: string | null;
  submitLabel?: string;
  destructive?: boolean;
  canSubmit?: boolean;
  pending?: boolean;
  onSubmit?: () => void;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending && canSubmit) onSubmit?.();
  }

  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && !pending && onClose()} role={destructive ? "alertdialog" : "dialog"}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px="4">
          <Dialog.Content asChild>
            <form onSubmit={submit}>
              <Dialog.Header>
                <Dialog.Title>{title}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack direction="column" gap="4">
                  {message && <ErrorAlert message={message} />}
                  {children}
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button variant="outline" onClick={onClose} disabled={pending}>
                  {onSubmit ? "Cancel" : "Close"}
                </Button>
                {onSubmit && (
                  <Button type="submit" colorPalette={destructive ? "red" : undefined} loading={pending} disabled={!canSubmit}>
                    {submitLabel}
                  </Button>
                )}
              </Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" disabled={pending} />
              </Dialog.CloseTrigger>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
