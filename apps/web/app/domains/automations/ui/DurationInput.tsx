import { Field, Input, NativeSelect, Stack } from "@chakra-ui/react";
import { useId, useState } from "react";
import { splitDuration, UNIT_MS, UNITS, type DurationUnit } from "../hooks/durations";
import type { SettingsField } from "../hooks/settingsFields";

/** A time in milliseconds, entered as a number and a unit. The unit stays while the number is empty. */
export default function DurationInput({
  field: { title, description },
  value,
  error,
  onChange,
  onBlur,
}: {
  field: SettingsField;
  value: number | undefined;
  error?: string;
  onChange: (value: number | undefined) => void;
  onBlur: () => void;
}) {
  // Opens in the unit it reads best in, and in minutes when empty.
  const [amount, setAmount] = useState(() => (value === undefined ? "" : String(splitDuration(value).amount)));
  const [unit, setUnit] = useState<DurationUnit>(() => (value === undefined ? "minutes" : splitDuration(value).unit));
  // Its own id: inside the Field, the select would otherwise take the number's, which the label points at.
  const unitId = useId();
  const send = (text: string, to: DurationUnit) => onChange(text === "" ? undefined : Math.round(Number(text) * UNIT_MS[to]));

  return (
    <Field.Root invalid={!!error}>
      <Field.Label>{title}</Field.Label>
      <Stack direction="row" gap="2" w="full">
        <Input
          type="number"
          min="0"
          flex="1"
          value={amount}
          onChange={({ target }) => {
            setAmount(target.value);
            send(target.value, unit);
          }}
          onBlur={onBlur}
        />
        <NativeSelect.Root w="auto">
          <NativeSelect.Field
            id={unitId}
            aria-label="Unit"
            value={unit}
            onChange={({ target }) => {
              const next = UNITS.find((each) => each === target.value) ?? unit;
              setUnit(next);
              send(amount, next);
            }}
          >
            {UNITS.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      </Stack>
      {description && <Field.HelperText>{description}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
