import { Button, Field, Heading, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { useSetHouseholdTimeZone } from "@maple/calendar";
import { useState, type FormEvent } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";

/** Every zone this browser knows, and the one it is in. */
function zoneChoices(): { zones: string[]; browser: string } {
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = Intl.supportedValuesOf("timeZone");
  return { zones: zones.includes(browser) ? zones : [browser, ...zones], browser };
}

/** For a parent, in place of the list, while the household has no time zone. */
export default function TimeZonePanel() {
  const [{ zones, browser }] = useState(zoneChoices);
  const [zone, setZone] = useState(browser);
  const save = useSetHouseholdTimeZone();
  const { message, fields } = readError(save.error, ["timeZone"]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending) save.mutate({ timeZone: zone });
  }

  return (
    <Stack as="form" onSubmit={submit} direction="column" gap="4" maxW="md" p="4" borderWidth="1px" rounded="md">
      <Heading as="h2" size="md">
        Choose your household's time zone
      </Heading>
      <Text color="fg.muted">Every time on the calendar is shown on this clock. It starts as this device's zone.</Text>
      {message && <ErrorAlert message={message} />}
      <Field.Root invalid={fields.timeZone !== undefined}>
        <Field.Label>Time zone</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field value={zone} onChange={(event) => setZone(event.target.value)}>
            {zones.map((name) => (
              <option key={name} value={name}>
                {name.replaceAll("_", " ")}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <Field.ErrorText>{fields.timeZone}</Field.ErrorText>
      </Field.Root>
      <Button type="submit" alignSelf="flex-start" loading={save.isPending}>
        Save
      </Button>
    </Stack>
  );
}
