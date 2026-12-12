import { Button, Center, Code, Stack, Text } from "@chakra-ui/react";

export default function ApiUnavailable({
  message,
  onRetry,
  onSignOut,
}: {
  message: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <Center minH="100dvh" p="6">
      <Stack direction="column" gap="4" align="center">
        <Text role="alert">{message}</Text>
        {import.meta.env.DEV && (
          <Text color="fg.muted" fontSize="sm">
            Is <Code>npm run dev -w @maple/functions</Code> running, and <Code>npm run db:up</Code>?
          </Text>
        )}
        <Stack direction="row" gap="2">
          <Button onClick={onRetry}>Retry</Button>
          <Button variant="outline" onClick={onSignOut}>
            Sign out
          </Button>
        </Stack>
      </Stack>
    </Center>
  );
}
