import { Checkbox, Field, Fieldset, Text, Textarea } from "@chakra-ui/react";
import { useRegisterApp } from "@maple/connected-apps";
import { ApiRequestError } from "@maple/identity";
import { APP_SCOPES, PERMISSIONS, RegisterAppRequestSchema, type AppScope, type RegisterAppRequest } from "@maple/schema";
import { useState } from "react";
import { useSession } from "~/domains/identity";
import FormDialog from "~/lib/FormDialog";
import { mayHaveWorked, readError, type ReadError } from "~/lib/readError";
import TextField from "~/lib/TextField";
import { describeScope } from "../hooks/describeScope";
import AppSecretDialog from "./AppSecretDialog";

const FIELDS = ["name", "redirectUrls", "scopes"] satisfies (keyof RegisterAppRequest)[];

/** One address a line, exactly as typed but for the spaces around it. */
const toAddresses = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** A refusal, with a name that is taken shown beside the name: the only conflict registering has. */
function readRefusal(error: Error | null): ReadError {
  const { message, fields } = readError(error, FIELDS);
  if (message !== null && error instanceof ApiRequestError && error.status === 409) return { message: null, fields: { name: message } };
  return { message, fields };
}

export default function RegisterAppDialog({ cognitoDomain, onClose }: { cognitoDomain: string | null; onClose: () => void }) {
  const { can } = useSession();
  const register = useRegisterApp();
  const [name, setName] = useState("");
  const [addresses, setAddresses] = useState("");
  const [scopes, setScopes] = useState<AppScope[]>([]);
  const [checked, setChecked] = useState<ReadError["fields"]>({});
  // The API refuses a scope the person doesn't hold, so it isn't offered.
  const offered = APP_SCOPES.filter((scope) => can(scope));
  const { message, fields: refused } = readRefusal(register.error);
  const fields = { ...refused, ...checked };

  if (register.data) {
    return (
      <AppSecretDialog
        registration={register.data}
        cognitoDomain={cognitoDomain}
        onDone={() => {
          register.reset();
          onClose();
        }}
      />
    );
  }

  // The app may exist, and its secret is lost, so there is no form to send again.
  if (mayHaveWorked(register.error)) {
    const canCheck = can(PERMISSIONS.READ_APP_HOUSEHOLD) && can(PERMISSIONS.REMOVE_APP_HOUSEHOLD);
    return (
      <FormDialog
        title="Register an app"
        message={message}
        messageDetail={
          canCheck
            ? "It may have been registered. Close this and check the list. If it's there, remove it and register it again, because its secret can't be shown."
            : "It may have been registered. Ask someone who manages the household's apps to look. If it's there, they need to remove it before you register it again, because its secret can't be shown."
        }
        onClose={onClose}
      />
    );
  }

  function submit() {
    const redirectUrls = toAddresses(addresses);
    const parsed = RegisterAppRequestSchema.safeParse({ name, redirectUrls, scopes });
    if (parsed.success) {
      setChecked({});
      register.mutate(parsed.data);
      return;
    }
    const problems: ReadError["fields"] = {};
    for (const { path, message: problem } of parsed.error.issues) {
      const [field, index] = path;
      const address = field === "redirectUrls" && typeof index === "number" ? redirectUrls[index] : undefined;
      problems[String(field)] ??= address === undefined ? problem : `${address}: ${problem}`;
    }
    register.reset(); // what the server said was about the last try
    setChecked(problems);
  }

  return (
    <FormDialog
      title="Register an app"
      message={message}
      submitLabel="Register"
      canSubmit={offered.length > 0}
      pending={register.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField label="Name" help="People see it when the app asks for access." required value={name} error={fields.name} onValueChange={setName} />
      <Field.Root invalid={fields.redirectUrls !== undefined} required>
        <Field.Label>
          Redirect addresses
          <Field.RequiredIndicator />
        </Field.Label>
        <Textarea
          autoresize
          rows={2}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={addresses}
          onChange={(event) => setAddresses(event.target.value)}
        />
        <Field.HelperText>
          Where maple sends people back to, one on each line. Copy them from the app: they must match exactly. Use https, or http on
          localhost.
        </Field.HelperText>
        <Field.ErrorText overflowWrap="anywhere">{fields.redirectUrls}</Field.ErrorText>
      </Field.Root>
      <Fieldset.Root invalid={fields.scopes !== undefined}>
        <Fieldset.Legend>What it may do for someone who allows it</Fieldset.Legend>
        <Fieldset.Content mt="2">
          {offered.length === 0 && <Text>You don't have any of the permissions an app can be given, so you can't register one.</Text>}
          {offered.map((scope) => (
            <Checkbox.Root
              key={scope}
              alignItems="flex-start"
              checked={scopes.includes(scope)}
              onCheckedChange={({ checked: on }) =>
                setScopes((current) => (on === true ? [...current, scope] : current.filter((other) => other !== scope)))
              }
            >
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>{describeScope(scope)}</Checkbox.Label>
            </Checkbox.Root>
          ))}
        </Fieldset.Content>
        <Fieldset.ErrorText>{fields.scopes}</Fieldset.ErrorText>
      </Fieldset.Root>
    </FormDialog>
  );
}
