import { Button, CloseButton, Dialog, Portal, Stack } from "@chakra-ui/react";
import { useRef, type FormEvent } from "react";
import ErrorAlert from "~/lib/ErrorAlert";

/**
 * The frame of a dialog that sends something: a form with the server's message above it. While a request is under way
 * it can't be closed, because closing could lose a password or secret that is about to arrive. Without `onSubmit` there is
 * only Close.
 */
export default function FormDialog({
  title,
  message,
  messageDetail,
  submitLabel,
  destructive = false,
  canSubmit = true,
  pending = false,
  startOnDialog = false,
  finalFocusEl,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  message?: string | null;
  /** A line below the message, shown only with it. */
  messageDetail?: string;
  submitLabel?: string;
  destructive?: boolean;
  canSubmit?: boolean;
  pending?: boolean;
  /** Start on an element marked `data-autofocus`, or the dialog itself until there is one, not on the first control. */
  startOnDialog?: boolean;
  /** What to focus on closing. Null, the default, is what opened the dialog. */
  finalFocusEl?: () => HTMLElement | null;
  onSubmit?: () => void;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending && canSubmit) onSubmit?.();
  }

  return (
    <Dialog.Root
      open
      onOpenChange={({ open }) => !open && !pending && onClose()}
      role={destructive ? "alertdialog" : "dialog"}
      initialFocusEl={startOnDialog ? () => content.current?.querySelector<HTMLElement>("[data-autofocus]") ?? content.current : undefined}
      finalFocusEl={finalFocusEl}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px="4">
          <Dialog.Content asChild ref={content}>
            <form onSubmit={submit}>
              <Dialog.Header>
                <Dialog.Title overflowWrap="anywhere">{title}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack direction="column" gap="4">
                  {message && <ErrorAlert message={message} detail={messageDetail} />}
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
