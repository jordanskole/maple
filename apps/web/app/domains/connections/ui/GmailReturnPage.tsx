import { Spinner, Stack, Text } from "@chakra-ui/react";
import { useEffect, useRef } from "react";
import { useFinishGmail } from "../api/mailboxes";

/**
 * Where Google sends the browser back to. `search` is the address as Google sent it. It is cleared from the address bar
 * before anything is posted, and posted once, however often the effect runs. `onDone` runs when it is over: `failed` is
 * true when Google said no, sent no code, or the API refused.
 */
export default function GmailReturnPage({ search, onDone }: { search: string; onDone: (failed: boolean) => void }) {
  const finish = useFinishGmail();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode runs this twice; the code can be used once
    started.current = true;
    const params = new URLSearchParams(search);
    const code = params.get("code");
    const state = params.get("state");
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (params.has("error") || !code || !state) return onDone(true);
    finish.mutateAsync({ code, state }).then(
      () => onDone(false),
      () => onDone(true),
    );
  }, [search, onDone, finish]);

  return (
    <Stack direction="row" align="center" gap="3" p={{ base: "4", md: "6" }}>
      <Spinner />
      <Text>Connecting Gmail…</Text>
    </Stack>
  );
}
