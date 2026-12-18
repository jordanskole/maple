import type { Appointment } from "./event.js";
import { addDays, startOfLocalDay } from "./local-time.js";
import { toUtcRange } from "./range.js";

/**
 * The appointments that happen during `from` to `to` (inclusive) on the household's clock.
 * `listAppointments` matches each appointment's own-zone dates, so a 10:30 PM Los Angeles one is on
 * the 18th there but the 19th in Detroit: list two days either side (zones are up to 26 hours apart), then keep what this says.
 * A timed one with no end is an instant, kept when it starts inside. Keeps the input order.
 */
export function agendaWindow(
  appointments: Appointment[],
  timeZone: string,
  range: { from: string; to: string },
): Appointment[] {
  const windowStart = startOfLocalDay(range.from, timeZone).getTime();
  const windowEnd = startOfLocalDay(addDays(range.to, 1), timeZone).getTime();
  return appointments.filter((appointment) => {
    const { start, end } = toUtcRange(appointment.timing, timeZone);
    if (start.getTime() === end.getTime()) return windowStart <= start.getTime() && start.getTime() < windowEnd;
    return start.getTime() < windowEnd && end.getTime() > windowStart;
  });
}
