import { Button, Field, Grid, Stack, Textarea } from "@chakra-ui/react";
import { MAX_BODY_LENGTH } from "@maple/schema";
import { useRef, useState } from "react";
import { useDrafts } from "../hooks/useChat";

/** What decides how the text wraps, the same for the box and its unseen copy. */
const SHAPE = {
  gridArea: "1 / 1",
  minW: "0",
  minH: "10",
  maxH: "40",
  px: "3",
  py: "2",
  borderWidth: "1px",
  // iOS zooms in on a box with text smaller than this.
  fontSize: { base: "md", md: "sm" },
  lineHeight: "1.375",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  overflow: "hidden",
} as const;

/** A plain text box. The text stays until it is handed over, so a refused message isn't lost. */
export default function Composer({
  placeholder,
  place,
  onSend,
}: {
  placeholder: string;
  /** The room, or the thread, that is written to. Its draft is kept while this is off the screen. */
  place: string;
  onSend: (body: string) => void;
}) {
  const drafts = useDrafts();
  const [text, setText] = useState(drafts.get(place) ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const body = text.trim();
  const isTooLong = body.length > MAX_BODY_LENGTH;

  function write(next: string) {
    setText(next);
    drafts.set(place, next);
  }

  function submit() {
    // A phone closes its keyboard when the button takes the focus.
    box.current?.focus();
    if (body === "" || isTooLong) return;
    onSend(body);
    write("");
  }

  return (
    <Stack direction="row" gap="2" align="flex-end" p={{ base: "3", md: "4" }} borderTopWidth="1px" flexShrink="0">
      <Field.Root invalid={isTooLong} flex="1">
        {/*
          As tall as its text, up to a limit: the same text, unseen, is in the same grid cell. Chakra's `autoresize`
          shrinks the box for a moment to measure it, which scrolls the messages above away from their end.
        */}
        <Grid w="full" data-text={text} _after={{ ...SHAPE, content: 'attr(data-text) " "', visibility: "hidden", borderColor: "transparent" }}>
          <Textarea
            {...SHAPE}
            ref={box}
            value={text}
            onChange={(event) => write(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey) return;
              // This Enter chooses a word in an input method. Safari has ended the composition by now, and tells only by 229.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              submit();
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            rows={1}
            resize="none"
            overflowY="auto"
          />
        </Grid>
        <Field.ErrorText>
          {`A message can have at most ${MAX_BODY_LENGTH.toLocaleString("en-US")} characters. This one has ${body.length.toLocaleString("en-US")}.`}
        </Field.ErrorText>
      </Field.Root>
      <Button onClick={submit} disabled={body === "" || isTooLong}>
        Send
      </Button>
    </Stack>
  );
}
