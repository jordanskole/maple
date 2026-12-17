import { addDays, LocalDateSchema, type Appointment, type AppointmentChangeContent } from "@maple/schema";

/** The kinds of timing the form offers: the schema's own. */
export type When = Appointment["timing"]["kind"];

const WHENS: readonly When[] = ["timed", "allDay", "timeTbd"];

/** Whether a string from a select is one of the kinds of timing. */
export function isWhen(value: string): value is When {
  return WHENS.some((when) => when === value);
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00Z`) / 86_400_000;

/** The draft with a new start date. The end date moves with it, so the appointment keeps how many days it covers. */
export function moveStart(draft: Draft, startDate: string): Draft {
  const real = (date: string) => LocalDateSchema.safeParse(date).success;
  if (!real(startDate) || !real(draft.startDate) || !real(draft.endDate)) return { ...draft, startDate };
  return { ...draft, startDate, endDate: addDays(startDate, dayNumber(draft.endDate) - dayNumber(draft.startDate)) };
}

/**
 * The form's state, as typed. `startDate` is the day (all day: the first), `endDate` the last day or the day a timed
 * one ends (blank: the start date), and the times are `HH:MM` (a blank end time means no end).
 */
export type Draft = {
  title: string;
  when: When;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  timeZone: string;
  memberIds: string[];
  location: string;
  description: string;
  url: string;
  tentative: boolean;
  /** Not a field of the form: carried so that a draft of a cancelled appointment saves as cancelled, never revived. */
  cancelled: boolean;
};

/** A new appointment on `date`, at a time still to fill in, on the household's clock. */
export function emptyDraft(householdTimeZone: string, date: string): Draft {
  return {
    title: "",
    when: "timed",
    startDate: date,
    startTime: "",
    endDate: date,
    endTime: "",
    timeZone: householdTimeZone,
    memberIds: [],
    location: "",
    description: "",
    url: "",
    tentative: false,
    cancelled: false,
  };
}

/** The form for an appointment's version. An all-day one keeps the household's zone in case it becomes timed. */
export function draftFrom(appointment: Appointment, householdTimeZone: string): Draft {
  const { timing } = appointment;
  const base = {
    title: appointment.title,
    memberIds: [...appointment.memberIds],
    location: appointment.location ?? "",
    description: appointment.description ?? "",
    url: appointment.url ?? "",
    tentative: appointment.status === "tentative",
    cancelled: appointment.status === "cancelled",
  };
  switch (timing.kind) {
    case "allDay":
      return {
        ...base,
        when: "allDay",
        startDate: timing.start,
        startTime: "",
        endDate: timing.endInclusive,
        endTime: "",
        timeZone: householdTimeZone,
      };
    case "timeTbd":
      return {
        ...base,
        when: "timeTbd",
        startDate: timing.date,
        startTime: "",
        endDate: timing.date,
        endTime: "",
        timeZone: timing.timeZone,
      };
    case "timed":
      return {
        ...base,
        when: "timed",
        startDate: timing.start.slice(0, 10),
        startTime: timing.start.slice(11),
        endDate: timing.end?.slice(0, 10) ?? timing.start.slice(0, 10),
        endTime: timing.end?.slice(11) ?? "",
        timeZone: timing.timeZone,
      };
  }
}

const orNull = (text: string) => (text.trim() === "" ? null : text);

/** What the form says, to check with the schema and send. Extensions are left to the caller (a change sends none). */
export function toContent(draft: Draft): AppointmentChangeContent {
  const endDate = draft.endDate || draft.startDate;
  const timing: AppointmentChangeContent["timing"] =
    draft.when === "allDay"
      ? { kind: "allDay", start: draft.startDate, endInclusive: endDate }
      : draft.when === "timeTbd"
        ? { kind: "timeTbd", date: draft.startDate, timeZone: draft.timeZone }
        : {
            kind: "timed",
            start: `${draft.startDate}T${draft.startTime}`,
            end: draft.endTime ? `${endDate}T${draft.endTime}` : null,
            timeZone: draft.timeZone,
          };
  return {
    title: draft.title,
    description: orNull(draft.description),
    location: orNull(draft.location),
    url: orNull(draft.url.trim()),
    timing,
    status: draft.cancelled ? "cancelled" : draft.tentative ? "tentative" : "confirmed",
    memberIds: draft.memberIds,
  };
}

const PLAIN_FIELDS = ["title", "memberIds", "location", "description", "url"] as const;

export type FieldName = "start" | "end" | "timeZone" | (typeof PLAIN_FIELDS)[number];

/** The form field an issue's path belongs to, from the client's check or the server's (`content.…` in a change). */
export function fieldOf(path: string): FieldName | null {
  const [first, second] = path.replace(/^content\./, "").split(".");
  if (first === "timing") {
    if (second === "start" || second === "date") return "start";
    if (second === "end" || second === "endInclusive") return "end";
    if (second === "timeZone") return "timeZone";
    return "start";
  }
  return PLAIN_FIELDS.find((field) => field === first) ?? null;
}
