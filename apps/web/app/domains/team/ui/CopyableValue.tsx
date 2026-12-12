import { Button, Code, Stack, Text } from "@chakra-ui/react";
import { useRef, useState } from "react";
import { copyText } from "../hooks/copyText";

/** A value to read or copy, shown whole however narrow the screen. */
export default function CopyableValue({ label, value }: { label: string; value: string }) {
  const shown = useRef<HTMLElement>(null);
  const [result, setResult] = useState<"copied" | "failed" | null>(null);

  async function copy() {
    if (shown.current) setResult((await copyText(value, shown.current)) ? "copied" : "failed");
  }

  return (
    <Stack direction="column" gap="1">
      <Text fontSize="sm" fontWeight="medium">
        {label}
      </Text>
      <Stack direction="row" gap="2" align="center" justify="space-between">
        <Code ref={shown} size="lg" wordBreak="break-all" translate="no">
          {value}
        </Code>
        <Button size="sm" variant="outline" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
          {result === "copied" ? "Copied" : "Copy"}
        </Button>
      </Stack>
      <Text role="status" fontSize="sm" color={result === "failed" ? "fg.error" : "fg.muted"}>
        {result === "copied" && `${label} copied.`}
        {result === "failed" && "Couldn't copy. Select it and copy it yourself, or write it down."}
      </Text>
    </Stack>
  );
}
