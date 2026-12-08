import { Button, Input, Stack } from "@chakra-ui/react";
import { useState } from "react";

export default function SignInForm({
  busy,
  onSignIn,
}: {
  busy: boolean;
  onSignIn: (user: string, password: string) => void;
}) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Stack
      as="form"
      gap="2"
      maxW="sm"
      onSubmit={(event) => {
        event.preventDefault();
        onSignIn(user.trim(), password);
      }}
    >
      <Input value={user} onChange={(e) => setUser(e.target.value)} placeholder="Account" aria-label="Account" />
      <Input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password"
        aria-label="Password"
      />
      <Button type="submit" loading={busy} disabled={user.trim() === "" || password === ""}>
        Sign in
      </Button>
    </Stack>
  );
}
