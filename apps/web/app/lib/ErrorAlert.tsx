import { Alert } from "@chakra-ui/react";

/** A failure in words, announced when it appears. `detail` is a line below the message. `children` is for a way out, such as Retry. */
export default function ErrorAlert({ message, detail, children }: { message: string; detail?: string; children?: React.ReactNode }) {
  return (
    <Alert.Root status="error" role="alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{message}</Alert.Title>
        {detail && <Alert.Description>{detail}</Alert.Description>}
      </Alert.Content>
      {children}
    </Alert.Root>
  );
}
