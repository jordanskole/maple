import { Badge, Box, Button, Heading, Stack, Text } from "@chakra-ui/react";
import type { AgendaDay as Day, AgendaEntry } from "@maple/calendar";
import type { Appointment, CalendarMember } from "@maple/schema";
import { useId } from "react";
import { formatDayHeading, formatEntryTime } from "../hooks/format";

/** Who an appointment is about, by name, in the list's order. A removed person says so. */
function names(appointment: Appointment, members: CalendarMember[]): string {
  return members
    .filter((member) => appointment.memberIds.includes(member.id))
    .map((member) => (member.removed ? `${member.displayName} (removed)` : member.displayName))
    .join(", ");
}

function Row({ entry, timeZone, members }: { entry: AgendaEntry; timeZone: string; members: CalendarMember[] }) {
  const { appointment } = entry;
  return (
    <>
      <Text as="span" flexShrink={0} w={{ base: "28", md: "36" }} color="fg.muted">
        {formatEntryTime(entry, timeZone)}
      </Text>
      <Text as="span" fontWeight="medium" truncate>
        {appointment.title}
      </Text>
      {appointment.status === "tentative" && (
        <Badge as="span" colorPalette="orange" variant="subtle">
          Tentative
        </Badge>
      )}
      <Text as="span" ms="auto" color="fg.muted" truncate>
        {names(appointment, members)}
      </Text>
    </>
  );
}

/** One day of the agenda. With `onOpen`, each row is a button that opens the appointment. */
export default function AgendaDay({
  day,
  today,
  timeZone,
  members,
  onOpen,
}: {
  day: Day;
  today: string;
  timeZone: string;
  members: CalendarMember[];
  onOpen?: (appointment: Appointment) => void;
}) {
  const headingId = useId();
  return (
    <Stack as="section" aria-labelledby={headingId} direction="column" gap="1">
      <Heading as="h2" size="sm" id={headingId}>
        {formatDayHeading(day.date, today)}
      </Heading>
      <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
        {day.entries.map((entry) => (
          <Box as="li" key={`${entry.appointment.id}-${day.date}`} borderBottomWidth="1px">
            {onOpen ? (
              <Button variant="ghost" w="full" justifyContent="flex-start" gap="3" px="2" onClick={() => onOpen(entry.appointment)}>
                <Row entry={entry} timeZone={timeZone} members={members} />
              </Button>
            ) : (
              <Stack direction="row" align="center" gap="3" px="2" py="2">
                <Row entry={entry} timeZone={timeZone} members={members} />
              </Stack>
            )}
          </Box>
        ))}
      </Stack>
    </Stack>
  );
}
