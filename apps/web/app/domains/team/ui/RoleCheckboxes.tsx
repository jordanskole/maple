import { Button, Checkbox, Fieldset, Spinner, Stack, Text } from "@chakra-ui/react";
import { canAssign } from "@maple/schema";
import { useRoles } from "@maple/team";
import { useSession } from "~/domains/identity";
import { readError } from "../hooks/readError";
import ErrorAlert from "./ErrorAlert";

/**
 * The household's roles to choose from. One that holds more than you do can't be given, so it is disabled, unless the
 * person already has it (`heldIds`): that one may be kept or taken away.
 */
export default function RoleCheckboxes({
  selectedIds,
  heldIds = [],
  error,
  onChange,
}: {
  selectedIds: string[];
  heldIds?: string[];
  error?: string;
  onChange: (roleIds: string[]) => void;
}) {
  const { session } = useSession();
  const roles = useRoles();
  const { message } = readError(roles.error);

  return (
    <Fieldset.Root invalid={error !== undefined}>
      <Fieldset.Legend>Roles</Fieldset.Legend>
      <Fieldset.Content mt="2">
        {message && (
          <ErrorAlert message={message}>
            <Button size="xs" variant="outline" loading={roles.isFetching} onClick={() => void roles.refetch()}>
              Retry
            </Button>
          </ErrorAlert>
        )}
        {!roles.data && !message && <Spinner aria-label="Loading roles" />}
        {roles.data?.map((role) => {
          const allowed = heldIds.includes(role.id) || canAssign(session.permissions, [role]);
          return (
            <Checkbox.Root
              key={role.id}
              alignItems="flex-start"
              disabled={!allowed}
              checked={selectedIds.includes(role.id)}
              onCheckedChange={({ checked }) =>
                onChange(checked === true ? [...selectedIds, role.id] : selectedIds.filter((id) => id !== role.id))
              }
            >
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>
                <Stack direction="column" gap="1">
                  <Text>{role.name}</Text>
                  {!allowed && (
                    <Text fontSize="xs" fontWeight="normal">
                      It has permissions you don't have.
                    </Text>
                  )}
                </Stack>
              </Checkbox.Label>
            </Checkbox.Root>
          );
        })}
      </Fieldset.Content>
      {selectedIds.length === 0 && error === undefined && <Fieldset.HelperText>Choose at least one role.</Fieldset.HelperText>}
      <Fieldset.ErrorText>{error}</Fieldset.ErrorText>
    </Fieldset.Root>
  );
}
