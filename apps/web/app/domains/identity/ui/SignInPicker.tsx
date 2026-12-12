import { Button, Center, Heading, Stack, Text } from "@chakra-ui/react";
import type { SignInChoice } from "@maple/identity";

export default function SignInPicker({
  choices,
  onChoose,
}: {
  choices: SignInChoice[];
  onChoose: (memberId: string) => void;
}) {
  return (
    <Center minH="100dvh" p="6">
      <Stack direction="column" gap="6" w="full" maxW="sm">
        <Stack direction="column" gap="1">
          <Heading size="lg">Who's using Maple?</Heading>
          <Text color="fg.muted" fontSize="sm">
            Local development sign-in with placeholder members.
          </Text>
        </Stack>
        <Stack direction="column" gap="2">
          {choices.map((choice) => (
            <Button
              key={choice.memberId}
              variant="outline"
              justifyContent="space-between"
              onClick={() => onChoose(choice.memberId)}
            >
              <Text>{choice.displayName}</Text>
              {choice.detail && (
                <Text color="fg.muted" fontSize="xs">
                  {choice.detail}
                </Text>
              )}
            </Button>
          ))}
        </Stack>
      </Stack>
    </Center>
  );
}
