import { Button, Center, Heading, Stack } from "@chakra-ui/react";

export default function SignInButton({ onSignIn }: { onSignIn: () => void }) {
  return (
    <Center minH="100dvh" p="6">
      <Stack direction="column" gap="6" align="center">
        <Heading size="lg">Maple</Heading>
        <Button onClick={onSignIn}>Sign in</Button>
      </Stack>
    </Center>
  );
}
