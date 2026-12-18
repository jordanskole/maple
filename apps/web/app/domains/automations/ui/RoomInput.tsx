import { Field, NativeSelect } from "@chakra-ui/react";
import { useRooms } from "~/domains/chat";

/** One of the chat rooms the person can read. The value is the room's id. */
export default function RoomInput({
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
  const { rooms, isPending, isFailed } = useRooms();
  const isEmpty = rooms.length === 0;
  const isKnown = rooms.some((room) => room.id === value);

  return (
    <Field.Root invalid={!!error} disabled={isEmpty}>
      <Field.Label>{title}</Field.Label>
      <NativeSelect.Root>
        <NativeSelect.Field value={value} onChange={(event) => onChange(event.target.value || undefined)} onBlur={onBlur}>
          {value === "" && <option value="">{isEmpty && isPending ? "Loading rooms…" : "Choose"}</option>}
          {value !== "" && !isKnown && <option value={value}>A room you can't see</option>}
          {rooms.map(({ id, name, visibility }) => (
            <option key={id} value={id}>
              {visibility === "private" ? `${name} (private)` : name}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      {isEmpty && !isPending && (
        <Field.HelperText role="status" color={isFailed ? "fg.error" : undefined}>
          {isFailed ? "The chat rooms couldn't be loaded." : "There are no chat rooms you can read yet."}
        </Field.HelperText>
      )}
      {description && <Field.HelperText>{description}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
