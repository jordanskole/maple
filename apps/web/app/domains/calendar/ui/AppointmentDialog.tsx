import {
  Button,
  Checkbox,
  CloseButton,
  Dialog,
  Field,
  Fieldset,
  Input,
  NativeSelect,
  Portal,
  Spinner,
  Stack,
  Text,
  Textarea,
} from "@chakra-ui/react";
import { useAddAppointment, useAppointment, useCalendarPeople, useChangeAppointment } from "@maple/calendar";
import { ApiRequestError } from "@maple/identity";
import {
  AppointmentChangeContentSchema,
  AppointmentContentSchema,
  FieldErrorsSchema,
  type FieldErrors,
  type Appointment,
  type CalendarMember,
} from "@maple/schema";
import { useState, type FormEvent, type ReactNode } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { mayHaveWorked, readError } from "~/lib/readError";
import { timeZoneOptions } from "../hooks/format";
import { draftFrom, emptyDraft, fieldOf, isWhen, moveStart, toContent, type Draft, type FieldName, type When } from "../hooks/draft";

export type DialogTarget = { action: "add"; date: string } | { action: "edit"; appointment: Appointment; members: CalendarMember[] };

type Problems = { message: string | null; fields: Partial<Record<FieldName, string>> };
const NO_PROBLEMS: Problems = { message: null, fields: {} };

/** Issues by path, from the client's check or the server's 400, onto the form's fields. One no field shows stays above the form. */
function placeIssues(issues: Readonly<FieldErrors>, message: string): Problems {
  const fields: Problems["fields"] = {};
  let allShown = issues.length > 0;
  for (const issue of issues) {
    const field = fieldOf(issue.path);
    if (field) fields[field] ??= issue.message;
    else allShown = false;
  }
  return { message: allShown ? null : message, fields };
}

/** A schema's issues with the form's content, on their fields. */
function schemaProblems(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Problems {
  return placeIssues(
    issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    "Check the form.",
  );
}

/** A failed save, in words, with field errors placed. */
function problemsOf(error: Error | null): Problems {
  if (!error) return NO_PROBLEMS;
  if (error instanceof ApiRequestError && error.code === "VALIDATION_ERROR") {
    const details = FieldErrorsSchema.safeParse(error.details);
    if (details.success) return placeIssues(details.data, error.message);
  }
  return { message: readError(error).message, fields: {} };
}

const isConflict = (error: Error | null) => error instanceof ApiRequestError && error.status === 409;

const WHEN: { value: When; label: string }[] = [
  { value: "timed", label: "At a time" },
  { value: "allDay", label: "All day" },
  { value: "timeTbd", label: "Time not known yet" },
];


/** Adds an appointment, or changes or cancels one. Belongs to the page, so the list can refresh under it. */
export default function AppointmentDialog({ target, timeZone, onClose }: { target: DialogTarget; timeZone: string; onClose: () => void }) {
  const editing = target.action === "edit" ? target : null;
  const [base, setBase] = useState<Appointment | null>(editing?.appointment ?? null);
  const [named, setNamed] = useState<CalendarMember[]>(editing?.members ?? []);
  const [draft, setDraft] = useState<Draft>(() =>
    editing ? draftFrom(editing.appointment, timeZone) : emptyDraft(timeZone, target.action === "add" ? target.date : ""),
  );
  const [checked, setChecked] = useState<Problems>(NO_PROBLEMS);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  // Their version was a cancel: saving the edits again would quietly bring it back, so only Close is left.
  const [cancelledByThem, setCancelledByThem] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);

  const people = useCalendarPeople();
  const add = useAddAppointment();
  const change = useChangeAppointment();
  const latest = useAppointment(editing?.appointment.id ?? null);
  const saving = editing ? change : add;
  // Only for the version in the form: the latest may be someone else's, saved since.
  const savedBy = latest.data?.appointment.version === base?.version ? latest.data?.savedBy : undefined;
  // Not the read of the latest version: it runs in the background from the start, for Load their version.
  const pending = add.isPending || change.isPending;
  const fromServer = problemsOf(saving.error);
  const message = checked.message ?? fromServer.message;
  const fields = { ...fromServer.fields, ...checked.fields };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  function save() {
    setReloadError(null);
    setChecked(NO_PROBLEMS);
    // An empty date or time would reach the schema as a malformed string, whose message is a pattern.
    const missing =
      draft.when === "timed" && (!draft.startDate || !draft.startTime)
        ? draft.startDate
          ? "Choose a start time"
          : "Choose a start date and time"
        : !draft.startDate
          ? "Choose a date"
          : null;
    if (missing) return setChecked({ message: null, fields: { start: missing } });
    // With no end time a timed appointment has no end, so a later end date alone would be dropped without a word.
    if (draft.when === "timed" && !draft.endTime && draft.endDate && draft.endDate !== draft.startDate)
      return setChecked({ message: null, fields: { end: "Choose an end time, or end on the start date" } });
    const content = toContent(draft);
    if (base) {
      const parsed = AppointmentChangeContentSchema.safeParse(content);
      if (!parsed.success)
        return setChecked(schemaProblems(parsed.error.issues));
      change.mutate({ id: base.id, fromVersion: base.version, content: parsed.data }, { onSuccess: onClose });
    } else {
      const parsed = AppointmentContentSchema.safeParse({ ...content, extensions: {} });
      if (!parsed.success)
        return setChecked(schemaProblems(parsed.error.issues));
      add.mutate(parsed.data, { onSuccess: onClose });
    }
  }

  function cancelAppointment() {
    if (!base) return;
    setReloadError(null);
    setChecked(NO_PROBLEMS);
    // The version as it is, not the edits: cancelling changes only the status. Checked like a save, so what the
    // server would refuse (a stored time the clock now skips) is said on its field.
    const parsed = AppointmentChangeContentSchema.safeParse({ ...toContent(draftFrom(base, timeZone)), status: "cancelled" });
    if (!parsed.success) return setChecked(schemaProblems(parsed.error.issues));
    change.mutate({ id: base.id, fromVersion: base.version, content: parsed.data }, { onSuccess: onClose });
  }

  async function loadTheirVersion() {
    setReloadError(null);
    const fresh = await latest.refetch();
    // A failed re-read keeps the copy from when the form opened, so it is never loaded over the edits.
    if (fresh.isError) return setReloadError(`Their version couldn't be loaded. ${readError(fresh.error).message}`);
    if (!fresh.data) return;
    if (fresh.data.appointment.status === "cancelled") {
      setCancelledByThem(true);
      change.reset();
      return;
    }
    setBase(fresh.data.appointment);
    setNamed(fresh.data.members);
    setDraft(draftFrom(fresh.data.appointment, timeZone));
    setChecked(NO_PROBLEMS);
    setConfirmingCancel(false);
    change.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending && !cancelledByThem) save();
  }

  // People it already names who have left stay listed, checked, so saving doesn't drop them by surprise.
  const removedNamed = named.filter((m) => m.removed && draft.memberIds.includes(m.id) && !people.data?.members.some((p) => p.id === m.id));
  const choices = [
    ...(people.data?.members ?? []).map((p) => ({ ...p, label: p.displayName })),
    ...removedNamed.map((m) => ({ ...m, label: `${m.displayName} (removed)` })),
  ];
  const addMayHaveWorked = !editing && mayHaveWorked(add.error);

  return (
    <Dialog.Root open onOpenChange={({ open }) => !open && !pending && onClose()}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px="4">
          <Dialog.Content asChild>
            <form onSubmit={submit} noValidate>
              <Dialog.Header>
                <Dialog.Title>{editing ? "Change appointment" : "Add appointment"}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack direction="column" gap="4">
                  {cancelledByThem ? (
                    <ErrorAlert
                      message="It was cancelled while you were editing it."
                      detail="It's off the calendar now. Close this to see the list."
                    />
                  ) : (
                    <>
                      {message && (
                        <ErrorAlert
                          message={message}
                          detail={addMayHaveWorked ? "It may have been added. Check the calendar before saving again." : undefined}
                        >
                          {editing && isConflict(change.error) && (
                            <Button size="xs" variant="outline" loading={latest.isFetching} onClick={() => void loadTheirVersion()}>
                              Load their version
                            </Button>
                          )}
                          {reloadError && <Text color="fg.error">{reloadError}</Text>}
                        </ErrorAlert>
                      )}

                      <TextInput label="Title" required value={draft.title} error={fields.title} onValueChange={(v) => set("title", v)} />

                      <Field.Root>
                        <Field.Label>When</Field.Label>
                        <NativeSelect.Root>
                          <NativeSelect.Field value={draft.when} onChange={(e) => isWhen(e.target.value) && set("when", e.target.value)}>
                            {WHEN.map(({ value, label }) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </NativeSelect.Field>
                          <NativeSelect.Indicator />
                        </NativeSelect.Root>
                      </Field.Root>

                      {draft.when === "allDay" && (
                        <Stack direction={{ base: "column", sm: "row" }} gap="3">
                          <TextInput
                            label="First day"
                            type="date"
                            required
                            value={draft.startDate}
                            error={fields.start}
                            onValueChange={(v) => setDraft((current) => moveStart(current, v))}
                          />
                          <TextInput
                            label="Last day"
                            type="date"
                            value={draft.endDate}
                            error={fields.end}
                            onValueChange={(v) => set("endDate", v)}
                          />
                        </Stack>
                      )}
                      {draft.when === "timeTbd" && (
                        <TextInput
                          label="Date"
                          type="date"
                          required
                          value={draft.startDate}
                          error={fields.start}
                          onValueChange={(v) => setDraft((current) => moveStart(current, v))}
                        />
                      )}
                      {draft.when === "timed" && (
                        <>
                          <Stack direction={{ base: "column", sm: "row" }} gap="3">
                            <TextInput
                              label="Start date"
                              type="date"
                              required
                              value={draft.startDate}
                              onValueChange={(v) => setDraft((current) => moveStart(current, v))}
                            />
                            <TextInput
                              label="Start time"
                              type="time"
                              required
                              value={draft.startTime}
                              error={fields.start}
                              onValueChange={(v) => set("startTime", v)}
                            />
                          </Stack>
                          <Stack direction={{ base: "column", sm: "row" }} gap="3">
                            <TextInput label="End date" type="date" value={draft.endDate} onValueChange={(v) => set("endDate", v)} />
                            <TextInput
                              label="End time"
                              type="time"
                              help="Optional"
                              value={draft.endTime}
                              error={fields.end}
                              onValueChange={(v) => set("endTime", v)}
                            />
                          </Stack>
                        </>
                      )}
                      {draft.when !== "allDay" && (
                        <Field.Root invalid={fields.timeZone !== undefined}>
                          <Field.Label>Time zone</Field.Label>
                          <NativeSelect.Root>
                            <NativeSelect.Field value={draft.timeZone} onChange={(e) => set("timeZone", e.target.value)}>
                              {timeZoneOptions(draft.timeZone).map(({ value, label }) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </NativeSelect.Field>
                            <NativeSelect.Indicator />
                          </NativeSelect.Root>
                          <Field.ErrorText>{fields.timeZone}</Field.ErrorText>
                        </Field.Root>
                      )}

                      <Fieldset.Root invalid={fields.memberIds !== undefined}>
                        <Fieldset.Legend>Who it's about</Fieldset.Legend>
                        <Fieldset.Content mt="2">
                          {!people.data && !people.error && <Spinner aria-label="Loading people" />}
                          {people.error && <Text color="fg.error">{readError(people.error).message}</Text>}
                          {choices.map((person) => (
                            <Checkbox.Root
                              key={person.id}
                              checked={draft.memberIds.includes(person.id)}
                              onCheckedChange={({ checked: on }) =>
                                set(
                                  "memberIds",
                                  on === true ? [...draft.memberIds, person.id] : draft.memberIds.filter((id) => id !== person.id),
                                )
                              }
                            >
                              <Checkbox.HiddenInput />
                              <Checkbox.Control />
                              <Checkbox.Label>{person.label}</Checkbox.Label>
                            </Checkbox.Root>
                          ))}
                        </Fieldset.Content>
                        <Fieldset.ErrorText>{fields.memberIds}</Fieldset.ErrorText>
                      </Fieldset.Root>

                      <TextInput
                        label="Location"
                        value={draft.location}
                        error={fields.location}
                        onValueChange={(v) => set("location", v)}
                      />
                      <Field.Root invalid={fields.description !== undefined}>
                        <Field.Label>Notes</Field.Label>
                        <Textarea value={draft.description} onChange={(e) => set("description", e.target.value)} />
                        <Field.ErrorText>{fields.description}</Field.ErrorText>
                      </Field.Root>
                      <TextInput label="Link" type="url" value={draft.url} error={fields.url} onValueChange={(v) => set("url", v)} />

                      <Checkbox.Root checked={draft.tentative} onCheckedChange={({ checked: on }) => set("tentative", on === true)}>
                        <Checkbox.HiddenInput />
                        <Checkbox.Control />
                        <Checkbox.Label>Tentative</Checkbox.Label>
                      </Checkbox.Root>

                      {editing &&
                        (confirmingCancel ? (
                          <Stack direction="column" gap="2" p="3" borderWidth="1px" rounded="md">
                            <Text>Cancel this appointment? It comes off the calendar for everyone.</Text>
                            <Stack direction="row" gap="2">
                              <Button colorPalette="red" size="sm" loading={change.isPending} onClick={cancelAppointment}>
                                Yes, cancel it
                              </Button>
                              <Button variant="outline" size="sm" disabled={pending} onClick={() => setConfirmingCancel(false)}>
                                Keep it
                              </Button>
                            </Stack>
                          </Stack>
                        ) : (
                          <Button
                            variant="outline"
                            colorPalette="red"
                            alignSelf="flex-start"
                            size="sm"
                            disabled={pending}
                            onClick={() => setConfirmingCancel(true)}
                          >
                            Cancel appointment
                          </Button>
                        ))}

                      {savedBy?.name && (
                        <Text fontSize="sm" color="fg.muted" overflowWrap="anywhere">
                          {savedBy.appName ? `Saved by ${savedBy.name} via ${savedBy.appName}` : `Saved by ${savedBy.name}`}
                        </Text>
                      )}
                    </>
                  )}
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button variant="outline" onClick={onClose} disabled={pending}>
                  Close
                </Button>
                {!cancelledByThem && (
                  <Button type="submit" loading={pending}>
                    {addMayHaveWorked ? "Save again" : "Save"}
                  </Button>
                )}
              </Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" disabled={pending} />
              </Dialog.CloseTrigger>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

/** A labelled input with its error beside it. */
function TextInput({
  label,
  error,
  help,
  required = false,
  type = "text",
  value,
  onValueChange,
}: {
  label: string;
  error?: string;
  help?: ReactNode;
  required?: boolean;
  type?: "text" | "date" | "time" | "url";
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <Field.Root invalid={error !== undefined} required={required}>
      <Field.Label>
        {label}
        <Field.RequiredIndicator />
      </Field.Label>
      <Input type={type} autoComplete="off" value={value} onChange={(e) => onValueChange(e.target.value)} />
      {help && <Field.HelperText>{help}</Field.HelperText>}
      <Field.ErrorText>{error}</Field.ErrorText>
    </Field.Root>
  );
}
