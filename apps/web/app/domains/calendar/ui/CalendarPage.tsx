import { Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { agendaDays, localDate, useAppointments, useHousehold } from "@maple/calendar";
import { addDays, PERMISSIONS, type Appointment, type CalendarMember } from "@maple/schema";
import { useState } from "react";
import { RequirePermission, useSession } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import { formatDayHeading } from "../hooks/format";
import AgendaDay from "./AgendaDay";
import AppointmentDialog, { type DialogTarget } from "./AppointmentDialog";
import TimeZonePanel from "./TimeZonePanel";

/** Days in one page of the agenda: three weeks. */
const WEEKS = 3;
const PAGE_DAYS = WEEKS * 7;

export default function CalendarPage() {
  return (
    <RequirePermission permission={PERMISSIONS.READ_CALENDAR_HOUSEHOLD}>
      <Calendar />
    </RequirePermission>
  );
}

type Open = (appointment: Appointment, members: CalendarMember[]) => void;

function Calendar() {
  const { can } = useSession();
  const household = useHousehold();
  // The dialog belongs to the page, not a row: the list refreshes under it.
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const canEdit = can(PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD);
  // The zone to work out times with: none when the household has none yet, or has one this device doesn't know.
  const timeZone = household.data && !household.data.timeZoneUnknown ? household.data.timeZone : null;
  // With no zone to use the dialog goes, and stays gone: it must not come back by itself if the zone does.
  if (dialog && household.data && timeZone === null) setDialog(null);
  const { message } = readError(household.error);

  return (
    <Stack direction="column" gap="6" p={{ base: "4", md: "6" }} maxW="4xl" mx="auto">
      <Stack direction="row" wrap="wrap" justify="space-between" align="center" gap="3">
        <Heading as="h1" size="lg">
          Calendar
        </Heading>
        {canEdit && timeZone && <Button onClick={() => setDialog({ action: "add", date: localDate(new Date(), timeZone) })}>Add</Button>}
      </Stack>

      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={household.isFetching} onClick={() => void household.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!household.data && !message && <Spinner aria-label="Loading the calendar" />}

      {household.data?.timeZoneUnknown && (
        // Never the zone chooser: saving there would replace the household's right zone for everyone.
        <Text color="fg.muted">
          {`This device doesn't know your household's time zone (${household.data.timeZone}). Update the app to see the calendar.`}
        </Text>
      )}
      {household.data &&
        household.data.timeZone === null &&
        (can(PERMISSIONS.UPDATE_HOUSEHOLD_HOUSEHOLD) ? <TimeZonePanel /> : <Text color="fg.muted">Your calendar isn't set up yet.</Text>)}
      {timeZone && (
        <Agenda
          timeZone={timeZone}
          onOpen={canEdit ? (appointment, members) => setDialog({ action: "edit", appointment, members }) : undefined}
        />
      )}
      {dialog && timeZone && <AppointmentDialog target={dialog} timeZone={timeZone} onClose={() => setDialog(null)} />}
    </Stack>
  );
}

/** From today on the household's clock, three weeks a page. "Show more" adds a page. */
function Agenda({ timeZone, onOpen }: { timeZone: string; onOpen?: Open }) {
  const [today] = useState(() => localDate(new Date(), timeZone));
  const [pages, setPages] = useState(1);
  return (
    <Stack direction="column" gap="6">
      {Array.from({ length: pages }, (_, page) => {
        const from = addDays(today, page * PAGE_DAYS);
        return <AgendaPage key={from} from={from} to={addDays(from, PAGE_DAYS - 1)} today={today} timeZone={timeZone} onOpen={onOpen} />;
      })}
      <Button variant="outline" alignSelf="center" onClick={() => setPages((count) => count + 1)}>
        Show more
      </Button>
    </Stack>
  );
}

function AgendaPage({ from, to, today, timeZone, onOpen }: { from: string; to: string; today: string; timeZone: string; onOpen?: Open }) {
  const list = useAppointments({ from, to });
  const { message } = readError(list.error);
  if (message)
    return (
      <ErrorAlert message={message}>
        <Button size="xs" variant="outline" loading={list.isFetching} onClick={() => void list.refetch()}>
          Retry
        </Button>
      </ErrorAlert>
    );
  if (!list.data) return <Spinner aria-label="Loading appointments" />;

  const days = agendaDays(list.data.appointments, timeZone, { from, to });
  // `useAppointments` leaves out an appointment this device can't read, such as one in a zone its time zone data lacks.
  const unreadable = list.data.unreadable && (
    <Text color="fg.muted">Some appointments can't be shown on this device. Update the app to see them.</Text>
  );
  if (days.length === 0)
    return (
      unreadable || (
        <Text color="fg.muted">
          Nothing on from {formatDayHeading(from, "")} to {formatDayHeading(to, "")}.
        </Text>
      )
    );
  return (
    <Stack direction="column" gap="5">
      {unreadable}
      {days.map((day) => (
        <AgendaDay
          key={day.date}
          day={day}
          today={today}
          timeZone={timeZone}
          members={list.data.members}
          onOpen={onOpen && ((appointment) => onOpen(appointment, list.data.members))}
        />
      ))}
    </Stack>
  );
}
