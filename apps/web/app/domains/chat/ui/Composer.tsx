import { Button, Stack, Textarea } from "@chakra-ui/react";
import { useState } from "react";

export default function Composer({ onSend }: { onSend: (body: string) => boolean }) {
  const [text, setText] = useState("");
  const blank = text.trim() === "";

  function submit() {
    if (blank) return;
    if (onSend(text)) setText("");
  }

  return (
    <Stack direction="row" gap="2" align="flex-end">
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder="Message the family"
        aria-label="Message"
        autoresize
        rows={1}
      />
      <Button onClick={submit} disabled={blank}>
        Send
      </Button>
    </Stack>
  );
}
