import { Field, Input, Stack, Textarea } from "@chakra-ui/react";
import { insertGroups, insertResult, type InsertOption } from "@maple/automations";
import type { AvailableResults } from "@maple/schema";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useShownProblem } from "../hooks/useShownProblem";
import InsertResultMenu from "./InsertResultMenu";

/** iOS zooms in on a field with text smaller than this. */
const FONT_SIZE = { base: "md", md: "sm" } as const;

/** A text field that can use earlier steps' results. The menu inserts where the cursor is, and gives the focus back. */
export default function ResultTextInput({
  label,
  place = label,
  value,
  results,
  multiline = false,
  linePerItem = false,
  problem,
  help,
  warning,
  onChange,
}: {
  label: string;
  /** The field's name where the label alone doesn't tell it from others: `Text, block 2`. */
  place?: string;
  value: string;
  results: AvailableResults;
  multiline?: boolean;
  /** The text is split into items at its line breaks. */
  linePerItem?: boolean;
  problem?: string;
  help?: ReactNode;
  /** Something to know that doesn't stop a save. */
  warning?: string;
  onChange: (value: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  // A field nobody has been in has its cursor at the start. People expect the end.
  const hasCursor = useRef(false);
  const { shown, visit } = useShownProblem(problem, value === "");
  const [cursor, setCursor] = useState<{ at: number } | null>(null);

  // Once the inserted text is in the field, and after the menu has given the focus back to its button.
  useEffect(() => {
    if (!cursor) return;
    const frame = requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(cursor.at, cursor.at);
    });
    return () => cancelAnimationFrame(frame);
  }, [cursor]);

  function selection() {
    const { selectionStart, selectionEnd } = field.current ?? {};
    return hasCursor.current ? { start: selectionStart ?? value.length, end: selectionEnd ?? value.length } : { start: value.length, end: value.length };
  }

  function insert(option: InsertOption) {
    const next = insertResult(value, selection(), option);
    onChange(next.text);
    hasCursor.current = true;
    setCursor({ at: next.cursor });
  }

  const input = {
    ref: field,
    value,
    fontSize: FONT_SIZE,
    onFocus: () => {
      hasCursor.current = true;
    },
    onBlur: visit,
  };
  return (
    <Field.Root invalid={!!shown}>
      <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="1" w="full">
        <Field.Label>{label}</Field.Label>
        {results.length > 0 && (
          <InsertResultMenu into={place} groupsNow={() => insertGroups({ results, text: value, at: selection().start, linePerItem })} onInsert={insert} />
        )}
      </Stack>
      {multiline ? (
        <Textarea {...input} rows={4} onChange={({ target }) => onChange(target.value)} />
      ) : (
        <Input {...input} onChange={({ target }) => onChange(target.value)} />
      )}
      {help && <Field.HelperText>{help}</Field.HelperText>}
      {warning && <Field.HelperText color="fg.warning">{warning}</Field.HelperText>}
      <Field.ErrorText overflowWrap="anywhere">{shown}</Field.ErrorText>
    </Field.Root>
  );
}
