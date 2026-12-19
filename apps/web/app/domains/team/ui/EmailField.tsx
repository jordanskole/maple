import TextField from "~/lib/TextField";

export default function EmailField({
  value,
  error,
  onValueChange,
}: {
  value: string;
  error?: string;
  onValueChange: (value: string) => void;
}) {
  return <TextField label="Email (optional)" type="email" value={value} error={error} onValueChange={onValueChange} />;
}
