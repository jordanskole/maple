import { Stack, Text } from "@chakra-ui/react";
import { useMemo, useState } from "react";
import type { z } from "zod";
import { problemAt, settingsFields, settingsProblems, type SettingsValues } from "@maple/automations";
import SettingInput from "./SettingInput";

/** The form for a trigger or action, made from its schema. A problem shows once the person has been to that field. */
export default function SettingsForm({
  schema,
  values,
  onChange,
}: {
  schema: z.ZodType | undefined;
  values: SettingsValues;
  onChange: (values: SettingsValues) => void;
}) {
  const fields = useMemo(() => (schema ? settingsFields(schema) : []), [schema]);
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const visit = (name: string) => setVisited((previous) => new Set(previous).add(name));
  const problems = schema ? settingsProblems(schema, values) : [];

  if (fields.length === 0) return <Text color="fg.muted">There is nothing to set.</Text>;
  return (
    <Stack direction="column" gap="5">
      {fields.map((field) => (
        <SettingInput
          key={field.name}
          field={field}
          value={values[field.name]}
          error={visited.has(field.name) || field.input === "multiSelect" ? problemAt(problems, field.name) : undefined}
          onChange={(value) => onChange({ ...values, [field.name]: value })}
          onBlur={() => visit(field.name)}
        />
      ))}
    </Stack>
  );
}
