import { Button, Code, Stack, Text } from "@chakra-ui/react";
import { useRef } from "react";
import { copyText } from "../hooks/copyText";

export type CopyResult = "copied" | "failed";

/** A value to read or copy, shown whole however narrow the screen. `result` is how copying it went, if it was the last. */
export default function CopyableValue({
  label,
  value,
  result,
  onResult,
}: {
  label: string;
  value: string;
  result: CopyResult | null;
  /** Null when a copy starts, then how it went. */
  onResult: (result: CopyResult | null) => void;
}) {
  const shown = useRef<HTMLElement>(null);

  async function copy() {
    if (!shown.current) return;
    onResult(null);
    const copied = await copyText(value, shown.current);
    // Long enough for a screen reader to notice the message went, so the same words are announced again.
    await new Promise((resolve) => setTimeout(resolve, 100));
    onResult(copied ? "copied" : "failed");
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
