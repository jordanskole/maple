import { Button, Stack, Text } from "@chakra-ui/react";
import type { RegisteredApp } from "@maple/schema";

/** An app registered in the household. Without `onRemove` there is no Remove button. */
export default function RegisteredAppRow({ app, onRemove }: { app: RegisteredApp; onRemove?: () => void }) {
  return (
    <Stack as="li" direction="row" justify="space-between" align="center" gap="3" py="3" borderBottomWidth="1px">
      <Stack direction="column" gap="1" minW="0" overflowWrap="anywhere">
        <Text fontWeight="medium">{app.name}</Text>
        {app.registeredBy !== null && (
          <Text fontSize="sm" color="fg.muted">
            Registered by {app.registeredBy}
          </Text>
        )}
        <Text fontSize="sm" color="fg.muted">
          Allowed by {app.people} {app.people === 1 ? "person" : "people"}
        </Text>
      </Stack>
      {onRemove && (
        <Button size="sm" variant="outline" flexShrink="0" aria-label={`Remove ${app.name}`} onClick={onRemove}>
          Remove
        </Button>
      )}
    </Stack>
  );
}
