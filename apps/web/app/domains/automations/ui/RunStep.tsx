import { Spinner, Text, Timeline } from "@chakra-ui/react";
import { IconCheck, IconPlayerPlay, IconPointFilled, IconX } from "@tabler/icons-react";
import type { ReactNode } from "react";

// Only "done" needs a label: the step's text says the others.
const LOOKS = {
  started: { colorPalette: "gray", icon: <IconPlayerPlay aria-hidden /> },
  done: { colorPalette: "green", icon: <IconCheck role="img" aria-label="done" /> },
  failed: { colorPalette: "red", icon: <IconX aria-hidden /> },
  running: { colorPalette: "blue", icon: <Spinner size="xs" aria-hidden /> },
  pending: { colorPalette: "gray", icon: <IconPointFilled aria-hidden /> },
} as const;

type RunStepProps = { state: keyof typeof LOOKS; title: string; note?: string; children?: ReactNode };

/** One step of a run's timeline, with whatever came of it below. */
export default function RunStep({ state, title, note, children }: RunStepProps) {
  const { colorPalette, icon } = LOOKS[state];
  return (
    <Timeline.Item as="li">
      <Timeline.Connector>
        <Timeline.Separator />
        <Timeline.Indicator colorPalette={colorPalette} color="colorPalette.fg">
          {icon}
        </Timeline.Indicator>
      </Timeline.Connector>
      {/* So a long result wraps or scrolls, and never widens the page. */}
      <Timeline.Content minW="0">
        <Timeline.Title>
          {title}
          {note && (
            <Text as="span" fontWeight="normal" color="fg.muted">
              {note}
            </Text>
          )}
        </Timeline.Title>
        {children}
      </Timeline.Content>
    </Timeline.Item>
  );
}
