import { Field, NativeSelect } from "@chakra-ui/react";
import { useMailboxes } from "~/domains/connections";

/**
 * One of the person's own mailboxes that isn't disconnected, by address, with "(needs reconnecting)" after one that
 * Google stopped answering for. The value is the mailbox's id. An id that isn't theirs names no address: whoever saved
 * the automation is the only one who may see it.
 */
export default function MailboxInput({
  title,
  description,
  value,
  error,
  onChange,
  onBlur,
}: {
  title: string;
  description?: string;
  value: string;
  error?: string;
  onChange: (value: string | undefined) => void;
  onBlur: () => void;
}) {
  const { mailboxes, isPending, isFailed } = useMailboxes();
  const choices = mailboxes.filter(({ status }) => status !== "disconnected");
  const isEmpty = choices.length === 0;
  const chosen = mailboxes.find(({ id }) => id === value);
  const isLoaded = !isPending && !isFailed;
  const unlisted = chosen ? `${chosen.address} (disconnected)` : isLoaded ? "Someone else's mailbox" : "A mailbox";

  return (
    <Field.Root invalid={!!error} disabled={isEmpty}>
      <Field.Label>{title}</Field.Label>
      <NativeSelect.Root>
        <NativeSelect.Field value={value} onChange={(event) => onChange(event.target.value || undefined)} onBlur={onBlur}>
          {value === "" && <option value="">{isPending ? "Loading mailboxes…" : "Choose"}</option>}
          {value !== "" && !choices.some(({ id }) => id === value) && <option value={value}>{unlisted}</option>}
          {choices.map(({ id, address, status }) => (
            <option key={id} value={id}>
              {status === "needsReconnect" ? `${address} (needs reconnecting)` : address}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      {isEmpty && !isPending && (
        <Field.HelperText role="status" color={isFailed ? "fg.error" : undefined}>
          {isFailed ? "Your mailboxes couldn't be loaded." : "Connect a mailbox in Connections first."}
        </Field.HelperText>
      )}
      {description && <Field.HelperText>{description}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
