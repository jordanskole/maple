import { createEvent, MAX_MAIL_IDS, PLACEHOLDER_HOUSEHOLD, validateAutomationConfig, type ActionContext, type MailIds } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { getNewEmail } from "./get-new-email.js";
import { registries } from "../index.js";
import { searchEmail } from "./search-email.js";

const MAILBOX = "01a252f3-3507-7000-8000-000000000001";
/** Gmail's message ids are 16 hexadecimal characters. */
const gmailId = (n: number) => n.toString(16).padStart(16, "0");

type MailCall = { kind: "search" | "new"; mailboxId: string; q: string | undefined; max?: number };

/**
 * A household in memory whose every mailbox holds `found`, keeping each mail call. `@maple/library` may import only
 * `@maple/schema` and zod, so this is a small copy of the runner's memory household.
 */
function household(found: MailIds = { ids: [], hasMore: false }) {
  const calls: MailCall[] = [];
  const ctx: ActionContext = {
    event: createEvent({ id: "1", source: "/test", type: "Test.Thing.Happened", time: "2026-12-21T12:00:00.000Z", householdid: PLACEHOLDER_HOUSEHOLD.id, data: {} }),
    idempotencyKey: "run-1:action-0",
    household: {
      householdId: PLACEHOLDER_HOUSEHOLD.id,
      timeZone: async () => null,
      listAppointments: async () => [],
      postMessage: async () => Promise.reject(new Error("It only reads")),
      async searchMail(mailboxId, q, max) {
        calls.push({ kind: "search", mailboxId, q, max });
        return found;
      },
      async newMail(mailboxId, q) {
        calls.push({ kind: "new", mailboxId, q });
        return found;
      },
    },
  };
  return { ctx, calls };
}

describe("the mail actions", () => {
  it("returns the count, hasMore, the mailbox and message ids only", async () => {
    const { ctx, calls } = household({ ids: [gmailId(1), gmailId(2)], hasMore: true });
    const params = searchEmail.params.parse({ mailbox: MAILBOX, query: "from:school.example has:attachment" });
    expect(params.max).toBe(25);
    const result = await searchEmail.run!(params, ctx);
    expect(result).toEqual({ count: 2, hasMore: true, mailboxId: MAILBOX, emails: [{ messageId: gmailId(1) }, { messageId: gmailId(2) }] });
    expect(searchEmail.output!.parse(result)).toEqual(result);
    expect(calls).toEqual([{ kind: "search", mailboxId: MAILBOX, q: "from:school.example has:attachment", max: 25 }]);
    // Nothing the search said comes back: it is in the automation, not the run log.
    expect(JSON.stringify(result)).not.toContain("school");
  });

  it("getNewEmail passes the optional search through", async () => {
    const { ctx, calls } = household({ ids: [gmailId(3)], hasMore: false });
    expect(await getNewEmail.run!(getNewEmail.params.parse({ mailbox: MAILBOX }), ctx)).toEqual({
      count: 1,
      hasMore: false,
      mailboxId: MAILBOX,
      emails: [{ messageId: gmailId(3) }],
    });
    await getNewEmail.run!(getNewEmail.params.parse({ mailbox: MAILBOX, query: "label:school" }), ctx);
    expect(calls).toEqual([
      { kind: "new", mailboxId: MAILBOX, q: undefined },
      { kind: "new", mailboxId: MAILBOX, q: "label:school" },
    ]);
  });

  it("the result for the most ids is under the run log's 32 KB", async () => {
    const { ctx } = household({ ids: Array.from({ length: MAX_MAIL_IDS }, (_, n) => gmailId(n)), hasMore: true });
    const result = await getNewEmail.run!(getNewEmail.params.parse({ mailbox: MAILBOX }), ctx);
    expect(result.count).toBe(MAX_MAIL_IDS);
    expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThan(32 * 1024);
  });

  it("refuses an unsafe search at save", () => {
    const save = (type: string, query: string) =>
      validateAutomationConfig(
        {
          trigger: { eventType: "Core.Schedule.Fired", time: "07:00", timeZone: "America/Chicago" },
          actions: [{ order: 0, action: { type, mailbox: MAILBOX, query } }],
        },
        registries,
      );
    for (const type of [searchEmail.type, getNewEmail.type]) {
      expect(save(type, "a) OR (b")).toEqual({ ok: false, issues: [`Action at order 0 (${type}): query: Check the brackets and quotes in this search`] });
      expect(save(type, '"(" a) OR (b ")"')).toEqual({ ok: false, issues: [`Action at order 0 (${type}): query: Check the brackets and quotes in this search`] });
      expect(save(type, "(a OR b) has:attachment")).toMatchObject({ ok: true });
      // "Insert a result" puts in a placeholder, which a search can't use: said in its own words, once.
      expect(save(type, "from:{{trigger.time}}")).toEqual({ ok: false, issues: [`Action at order 0 (${type}): query: A search can't use results from earlier steps.`] });
      expect(save(type, "{from:a.example from:b.example}")).toEqual({ ok: false, issues: [`Action at order 0 (${type}): query: Use OR rather than curly braces in a search.`] });
    }
  });

  it("keeps the search within 1 to 500 characters, and the most to return within 1 to 100", () => {
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "" }).success).toBe(false);
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "x".repeat(501) }).success).toBe(false);
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "x", max: 101 }).success).toBe(false);
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "x", max: 0 }).success).toBe(false);
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "x", max: 2.5 }).success).toBe(false);
    expect(getNewEmail.params.safeParse({ mailbox: MAILBOX, query: "" }).success).toBe(false);
    expect(getNewEmail.params.safeParse({ mailbox: "not-a-uuid" }).success).toBe(false);
  });

  it("refuses a blank search, and trims the rest; a cleared optional search is left out", () => {
    expect(searchEmail.params.safeParse({ mailbox: MAILBOX, query: "   " }).success).toBe(false);
    expect(getNewEmail.params.safeParse({ mailbox: MAILBOX, query: "   " }).success).toBe(false);
    expect(searchEmail.params.parse({ mailbox: MAILBOX, query: "  from:a  " }).query).toBe("from:a");
    expect(getNewEmail.params.parse({ mailbox: MAILBOX }).query).toBeUndefined();
    expect(getNewEmail.params.parse({ mailbox: MAILBOX, query: undefined }).query).toBeUndefined();
  });
});
