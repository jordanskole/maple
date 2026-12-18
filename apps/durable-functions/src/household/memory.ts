import { PLACEHOLDER_HOUSEHOLD, type AppointmentSummary, type Card, type HouseholdAccess } from "@maple/schema";

export type MemoryPost = { roomId: string; body: string; card?: Card; idempotencyKey: string };

/** For tests: a household in memory. It keeps what was posted, once per key, and gives back the appointments it was set up with. */
export function createMemoryHouseholdAccess({
  householdId = PLACEHOLDER_HOUSEHOLD.id,
  timeZone = null,
  appointments = {},
}: { householdId?: string; timeZone?: string | null; appointments?: Record<string, AppointmentSummary[]> } = {}): HouseholdAccess & {
  posts: MemoryPost[];
} {
  const posts: MemoryPost[] = [];
  return {
    posts,
    householdId,
    timeZone: async () => timeZone,
    async postMessage(roomId, message, idempotencyKey) {
      let at = posts.findIndex((post) => post.idempotencyKey === idempotencyKey);
      if (at === -1) at = posts.push({ roomId, ...message, idempotencyKey }) - 1;
      return { messageId: `01a252f3-3505-7000-8000-${String(at + 1).padStart(12, "0")}` };
    },
    listAppointments: async (day) => appointments[day] ?? [],
  };
}
