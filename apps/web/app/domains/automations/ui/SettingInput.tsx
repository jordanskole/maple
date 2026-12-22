import { Checkbox, CheckboxGroup, Field, Fieldset, Input, NativeSelect, Stack } from "@chakra-ui/react";
import type { SettingsField, SettingValue } from "@maple/automations";
import type { AvailableResults } from "@maple/schema";
import { useShownProblem } from "../hooks/useShownProblem";
import DurationInput from "./DurationInput";
import MailboxInput from "./MailboxInput";
import ResultTextInput from "./ResultTextInput";
import RoomInput from "./RoomInput";

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ZONES = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])].sort();

/** Every time zone the browser knows, and `current` even if it isn't one of them. */
const timeZones = (current: string) => (current === "" || ZONES.includes(current) ? ZONES : [current, ...ZONES]);

/** One setting: its label, the input for its kind, and what is wrong with it. */
export default function SettingInput({
  field,
  value,
  problem,
  results,
  onChange,
}: {
  field: SettingsField;
  value: SettingValue | undefined;
  problem?: string;
  /** What a text may use from the steps before this one. */
  results: AvailableResults;
  onChange: (value: SettingValue | undefined) => void;
}) {
  const { title, description, input, options = [], required } = field;
  const { shown, visit: onBlur } = useShownProblem(problem, value === undefined || value === "");
  // The checkboxes are never left half filled in, so there is no need to wait.
  const error = input === "multiSelect" ? problem : shown;
  if (input === "multiSelect") {
    const chosen = Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    return (
      <Fieldset.Root invalid={!!error}>
        <CheckboxGroup value={chosen} onValueChange={(next) => onChange(options.filter((option) => next.includes(option)))}>
          <Fieldset.Legend>{title}</Fieldset.Legend>
          <Stack direction="row" wrap="wrap" gap="3" pt="2">
            {options.map((option) => (
              <Checkbox.Root key={option} value={option}>
                <Checkbox.HiddenInput />
                <Checkbox.Control />
                <Checkbox.Label>{capitalize(option)}</Checkbox.Label>
              </Checkbox.Root>
            ))}
          </Stack>
        </CheckboxGroup>
        {description && <Fieldset.HelperText>{description}</Fieldset.HelperText>}
        <Fieldset.ErrorText>{error}</Fieldset.ErrorText>
      </Fieldset.Root>
    );
  }

  if (input === "duration") {
    const ms = typeof value === "number" ? value : undefined;
    return <DurationInput field={field} value={ms} error={error} onChange={onChange} onBlur={onBlur} />;
  }

  const text = value === undefined ? "" : String(value);
  if (input === "text" || input === "markdown" || input === "markdownList") {
    return (
      <ResultTextInput
        label={title}
        value={text}
        multiline={input !== "text"}
        linePerItem={input === "markdownList"}
        results={results}
        problem={problem}
        help={description}
        // An empty input is undefined, so an optional text that was cleared is left out rather than saved empty.
        onChange={(next) => onChange(next === "" && !required ? undefined : next)}
      />
    );
  }
  if (input === "mailbox") return <MailboxInput title={title} description={description} value={text} error={error} onChange={onChange} onBlur={onBlur} />;
  if (input === "room") return <RoomInput title={title} description={description} value={text} error={error} onChange={onChange} onBlur={onBlur} />;

  const choices = input === "timeZone" ? timeZones(text) : options;
  return (
    <Field.Root invalid={!!error}>
      <Field.Label>{title}</Field.Label>
      {input === "select" || input === "timeZone" ? (
        <NativeSelect.Root>
          <NativeSelect.Field value={text} onChange={(event) => onChange(event.target.value || undefined)} onBlur={onBlur}>
            {text === "" && <option value="">Choose</option>}
            {choices.map((option) => (
              <option key={option} value={option}>
                {input === "select" ? capitalize(option) : option}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      ) : (
        <Input
          type={input}
          value={text}
          onChange={({ target }) => onChange(input !== "number" ? target.value : target.value === "" ? undefined : Number(target.value))}
          onBlur={onBlur}
        />
      )}
      {description && <Field.HelperText>{description}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
