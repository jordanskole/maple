import TextField from "~/lib/TextField";

export default function UsernameField({
  value,
  error,
  onValueChange,
}: {
  value: string;
  error?: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <TextField
      label="Username"
      help="What they type to sign in."
      required
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      value={value}
      error={error}
      onValueChange={onValueChange}
    />
  );
}
