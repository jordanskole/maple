import { MAX_MAIL_IDS, PLACEHOLDER_HOUSEHOLD, type AppointmentSummary, type Card, type HouseholdAccess } from "@maple/schema";

export type MemoryPost = { roomId: string; body: string; card?: Card; idempotencyKey: string };
export type MemoryMailCall = { kind: "search" | "new"; mailboxId: string; q: string | undefined };

/**
 * For tests: a household in memory. It keeps what was posted, once per key, and gives back the appointments it was set up
 * with. Every mailbox holds `mail`, and each mail call is kept in `mailCalls`.
 */
export function createMemoryHouseholdAccess({
  householdId = PLACEHOLDER_HOUSEHOLD.id,
  timeZone = null,
  appointments = {},
  mail = { ids: [] },
}: {
  householdId?: string;
  timeZone?: string | null;
  appointments?: Record<string, AppointmentSummary[]>;
  mail?: { ids: string[]; hasMore?: boolean };
} = {}): HouseholdAccess & {
  posts: MemoryPost[];
  mailCalls: MemoryMailCall[];
} {
  const posts: MemoryPost[] = [];
  const mailCalls: MemoryMailCall[] = [];
  const found = (max: number) => ({ ids: mail.ids.slice(0, max), hasMore: mail.hasMore ?? mail.ids.length > max });
  return {
    posts,
    mailCalls,
    householdId,
    timeZone: async () => timeZone,
    async postMessage(roomId, message, idempotencyKey) {
      let at = posts.findIndex((post) => post.idempotencyKey === idempotencyKey);
      if (at === -1) at = posts.push({ roomId, ...message, idempotencyKey }) - 1;
      return { messageId: `01a252f3-3505-7000-8000-${String(at + 1).padStart(12, "0")}` };
    },
    listAppointments: async (day) => appointments[day] ?? [],
    async searchMail(mailboxId, q, max) {
      mailCalls.push({ kind: "search", mailboxId, q });
      return found(max);
    },
    async newMail(mailboxId, q) {
      mailCalls.push({ kind: "new", mailboxId, q });
      return found(MAX_MAIL_IDS);
    },
  };
}
