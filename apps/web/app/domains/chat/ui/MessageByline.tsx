import { Text } from "@chakra-ui/react";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Who said something and when: the time, with the day unless it was `today` (from `useToday`). */
export default function MessageByline({ name, sentAt, today }: { name: string; sentAt?: string; today?: string }) {
  const sent = sentAt === undefined ? null : new Date(sentAt);
  const isToday = sent?.toDateString() === today;

  return (
    <>
      <Text fontWeight="semibold" fontSize="sm" overflowWrap="anywhere">
        {name}
      </Text>
      {sent && (
        <Text as="span" color="fg.muted" fontSize="xs" flexShrink="0">
          <time dateTime={sentAt}>{(isToday ? time : dayAndTime).format(sent)}</time>
        </Text>
      )}
    </>
  );
}
