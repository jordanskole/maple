import { Field, Input, type InputProps } from "@chakra-ui/react";

/** A labelled text input with its error beside it. */
export default function TextField({
  label,
  help,
  error,
  required = false,
  onValueChange,
  ...input
}: {
  label: string;
  help?: string;
  error?: string;
  onValueChange: (value: string) => void;
} & InputProps) {
  return (
    <Field.Root invalid={error !== undefined} required={required}>
      <Field.Label>
        {label}
        <Field.RequiredIndicator />
      </Field.Label>
      <Input autoComplete="off" onChange={(event) => onValueChange(event.target.value)} {...input} />
      {help && <Field.HelperText>{help}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
