import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { isDroppedFact, newFact, problemAt, type Fact, type SettingsProblem } from "@maple/automations";
import { CARD_LIMITS, type AvailableResults } from "@maple/schema";
import { useRef } from "react";
import { useKeyedList } from "../hooks/useKeyedList";
import ResultTextInput from "./ResultTextInput";

/** The rows of a facts block, each a label and a value. There is always one. */
export default function FactsEditor({
  facts,
  blockNumber,
  problems,
  results,
  onChange,
}: {
  facts: Fact[];
  blockNumber: number;
  /** By their path from the list of facts: `0.label`. */
  problems: SettingsProblem[];
  results: AvailableResults;
  onChange: (facts: Fact[]) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const list = useKeyedList(facts.length, root);
  const firstField = (key: number) => `[data-fact="${key}"] input`;

  function add() {
    list.focusNext(firstField(list.next));
    list.add();
    onChange([...facts, newFact()]);
  }

  function remove(index: number) {
    const neighbour = list.keys[index + 1] ?? list.keys[index - 1];
    if (neighbour !== undefined) list.focusNext(firstField(neighbour));
    list.remove(index);
    onChange(facts.filter((_, i) => i !== index));
  }

  return (
    <Stack ref={root} direction="column" gap="4">
      <Text fontSize="xs" color="fg.muted">
        A fact without a label or a value is left out of the message.
      </Text>
      {facts.map((fact, index) => {
        const number = index + 1;
        const field = (name: keyof Fact, label: string) => ({
          label,
          place: `${label}, fact ${number}, block ${blockNumber}`,
          value: fact[name],
          results,
          problem: problemAt(problems, `${index}.${name}`),
          onChange: (value: string) => onChange(facts.map((each, i) => (i === index ? { ...each, [name]: value } : each))),
        });
        return (
          <Box key={list.keys[index]} data-fact={list.keys[index]} role="group" aria-label={`Fact ${number}`}>
            <Stack direction="column" gap="2">
              <ResultTextInput {...field("label", "Label")} warning={isDroppedFact(fact) ? "Add a label, or this fact is left out of the message." : undefined} />
              <ResultTextInput {...field("value", "Value")} />
              {facts.length > 1 && (
                <Button alignSelf="flex-start" variant="ghost" size="sm" minH={{ base: "11", md: "9" }} onClick={() => remove(index)}>
                  Remove fact {number}
                </Button>
              )}
            </Stack>
          </Box>
        );
      })}
      <Button alignSelf="flex-start" variant="outline" size="sm" minH={{ base: "11", md: "9" }} disabled={facts.length >= CARD_LIMITS.facts} onClick={add}>
        Add a fact
      </Button>
    </Stack>
  );
}
