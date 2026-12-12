import { Button, Checkbox, Fieldset, Spinner, Stack, Text } from "@chakra-ui/react";
import { canAssign, type HouseholdRole } from "@maple/schema";
import { useRoles } from "@maple/team";
import { useEffect, useRef } from "react";
import { useSession } from "~/domains/identity";
import { readError } from "~/lib/readError";
import ErrorAlert from "~/lib/ErrorAlert";

/**
 * The household's roles to choose from. One that holds more than you do can't be given, so it is disabled, unless the
 * person already has it (`heldIds`): that one may be kept or taken away. With `autoFocus`, the first one that can be
 * chosen takes the focus when the roles arrive, unless the person has already moved to another control.
 */
export default function RoleCheckboxes({
  selectedIds,
  heldIds = [],
  autoFocus = false,
  error,
  onChange,
}: {
  selectedIds: string[];
  heldIds?: string[];
  autoFocus?: boolean;
  error?: string;
  onChange: (roleIds: string[]) => void;
}) {
  const { session } = useSession();
  const roles = useRoles();
  const { message } = readError(roles.error);
  const isAllowed = (role: HouseholdRole) => heldIds.includes(role.id) || canAssign(session.permissions, [role]);
  const focusId = autoFocus ? roles.data?.find(isAllowed)?.id : undefined;

  const firstUsable = useRef<HTMLInputElement>(null);
  const hasRole = focusId !== undefined;
  useEffect(() => {
    // Until then the dialog around it has the focus.
    if (hasRole && document.activeElement?.contains(firstUsable.current)) firstUsable.current?.focus();
  }, [hasRole]);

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
          const allowed = isAllowed(role);
          const isFirst = role.id === focusId;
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
              <Checkbox.HiddenInput ref={isFirst ? firstUsable : undefined} data-autofocus={isFirst || undefined} />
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
