import { Badge, Text } from "@chakra-ui/react";
import { IconTopologyStar3 } from "@tabler/icons-react";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Who said something and when: the time, with the day unless it was `today` (from `useToday`). An automation shows the
 * icon the Automations link has, and says so.
 */
export default function MessageByline({
  name,
  sentAt,
  today,
  isAutomation = false,
}: {
  name: string;
  sentAt?: string;
  today?: string;
  isAutomation?: boolean;
}) {
  const sent = sentAt === undefined ? null : new Date(sentAt);
  const isToday = sent?.toDateString() === today;

  return (
    <>
      {isAutomation && <IconTopologyStar3 aria-hidden size="16" style={{ flexShrink: 0 }} />}
      <Text fontWeight="semibold" fontSize="sm" overflowWrap="anywhere">
        {name}
      </Text>
      {isAutomation && (
        <Badge size="xs" flexShrink="0">
          Automation
        </Badge>
      )}
      {sent && (
        <Text as="span" color="fg.muted" fontSize="xs" flexShrink="0">
          <time dateTime={sentAt}>{(isToday ? time : dayAndTime).format(sent)}</time>
        </Text>
      )}
    </>
  );
}
