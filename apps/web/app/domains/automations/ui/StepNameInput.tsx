import { Field, Input } from "@chakra-ui/react";
import { STEP_NAME_RULE, stepNameProblem } from "@maple/automations";

/** What later steps call this step's result. `typed` may be a name it can't have: then it keeps `name`. */
export default function StepNameInput({
  name,
  typed,
  others,
  onType,
  onDone,
}: {
  name: string;
  typed: string;
  others: readonly string[];
  onType: (typed: string) => void;
  onDone: () => void;
}) {
  const problem = stepNameProblem(typed, others);
  return (
    <Field.Root invalid={problem !== null}>
      <Field.Label>Step name</Field.Label>
      <Input
        value={typed}
        onChange={({ target }) => onType(target.value)}
        onBlur={onDone}
        fontSize={{ base: "md", md: "sm" }}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <Field.HelperText>Later steps use this step's result by this name.{problem === null && ` ${STEP_NAME_RULE}.`}</Field.HelperText>
      <Field.ErrorText>{`${problem}. It is still called "${name}".`}</Field.ErrorText>
    </Field.Root>
  );
}
