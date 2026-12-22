import { z } from "zod";
import type { Card } from "../chat/card.js";

/**
 * An appointment as an action's result: plain text, ready to put in a message. `location` is "" when there is none.
 * `time` is when it starts ("9:00 AM"), "All day", "Time TBD" for a date with no time yet, or "Continues" for one
 * that started on an earlier day. The titles are what the "Insert a result" menu shows.
 */
export const AppointmentSummarySchema = z.object({
  title: z.string().meta({ title: "Title" }),
  time: z.string().meta({ title: "Time" }),
  location: z.string().meta({ title: "Location" }),
  people: z.array(z.string()).meta({ title: "People" }),
});
export type AppointmentSummary = z.infer<typeof AppointmentSummarySchema>;

/** What an action may do in the household it runs for. The runner provides it, so a library needs no database. */
export type HouseholdAccess = {
  householdId: string;
  /** The household's IANA zone; null when it has not said. */
  timeZone(): Promise<string | null>;
  /** Posts as the automation; a retry with the same key posts once. Throws when the version's author may no longer post. */
  postMessage(roomId: string, message: { body: string; card?: Card }, idempotencyKey: string): Promise<{ messageId: string }>;
  /** Confirmed and tentative, on `day` (YYYY-MM-DD) of the household's clock: all-day first, then time TBD, then timed, each by start. */
  listAppointments(day: string): Promise<AppointmentSummary[]>;
  /** Message IDs from a mailbox of whoever saved this version, at most `max` (1 to MAX_SEARCH_RESULTS). Throws a person-readable Error naming no address or search. */
  searchMail(mailboxId: string, q: string, max: number): Promise<MailIds>;
  /** As searchMail, for the period since this automation's last successful run (docs/superpowers/specs/2026-12-18-gmail-design.md §5), at most MAX_MAIL_IDS. */
  newMail(mailboxId: string, q: string | undefined): Promise<MailIds>;
};

/** The most message ids one search returns. The run log's 32 KB output limit depends on it. */
export const MAX_MAIL_IDS = 500;

/** Gmail message IDs, in the order Gmail lists them, at most MAX_MAIL_IDS; `hasMore` when the search matched more than were returned. */
export const MailIdsSchema = z.object({ ids: z.array(z.string()).max(MAX_MAIL_IDS), hasMore: z.boolean() });
export type MailIds = z.infer<typeof MailIdsSchema>;

/** The most a `searchEmail` step may ask for, and `searchMail` accepts. */
export const MAX_SEARCH_RESULTS = 100;
