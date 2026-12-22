import { Text } from "@chakra-ui/react";
import type { Mailbox } from "@maple/schema";
import FormDialog from "~/lib/FormDialog";
import { readError } from "~/lib/readError";
import { useDisconnectMailbox } from "../api/mailboxes";

/** Asks before disconnecting. A failure stays in the dialog with Retry, and the mailbox stays in the list. */
export default function DisconnectMailboxDialog({ mailbox, onClose }: { mailbox: Mailbox; onClose: () => void }) {
  const disconnect = useDisconnectMailbox();

  return (
    <FormDialog
      title={`Disconnect ${mailbox.address}?`}
      message={readError(disconnect.error).message}
      submitLabel={disconnect.isError ? "Retry" : "Disconnect"}
      destructive
      pending={disconnect.isPending}
      onSubmit={() => disconnect.mutate(mailbox.id, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Text>Automations that use this mailbox will fail until you connect it again.</Text>
    </FormDialog>
  );
}
