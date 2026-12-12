import { Alert } from "@chakra-ui/react";

/** A failure in words, announced when it appears. `children` is for a way out, such as Retry. */
export default function ErrorAlert({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <Alert.Root status="error" role="alert">
      <Alert.Indicator />
      <Alert.Title flex="1">{message}</Alert.Title>
      {children}
    </Alert.Root>
  );
}
