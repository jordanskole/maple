import { Stack, Text } from "@chakra-ui/react";
import { useMemo } from "react";
import type { z } from "zod";
import { cardOf, problemAt, problemsUnder, settingsFields, type SettingsProblem, type SettingsValues } from "@maple/automations";
import type { AvailableResults } from "@maple/schema";
import CardEditor from "./CardEditor";
import SettingInput from "./SettingInput";

/** The form for a trigger or action, made from its schema. */
export default function SettingsForm({
  schema,
  values,
  problems,
  results,
  onChange,
}: {
  schema: z.ZodType | undefined;
  values: SettingsValues;
  problems: SettingsProblem[];
  results: AvailableResults;
  onChange: (values: SettingsValues) => void;
}) {
  const fields = useMemo(() => (schema ? settingsFields(schema) : []), [schema]);

  if (fields.length === 0) return <Text color="fg.muted">There is nothing to set.</Text>;
  return (
    <Stack direction="column" gap="5">
      {fields.map((field) => {
        const { name, title, input } = field;
        const set = (value: SettingsValues[string]) => onChange({ ...values, [name]: value });
        const problem = problemAt(problems, name);
        if (input !== "card") {
          return <SettingInput key={name} field={field} value={values[name]} problem={problem} results={results} onChange={set} />;
        }
        return (
          <CardEditor
            key={name}
            title={title}
            value={cardOf(values[name])}
            problem={problem}
            problems={problemsUnder(problems, name)}
            results={results}
            onChange={set}
          />
        );
      })}
    </Stack>
  );
}
