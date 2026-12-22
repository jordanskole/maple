import { describe, expect, it } from "vitest";
import { FinishGmailConnectRequestSchema, ListMailboxesResponseSchema, MailboxSchema, StartGmailConnectRequestSchema } from "./mailboxes.js";

describe("mailbox shapes", () => {
  it("reads a list with a mailbox in each status", () => {
    const mailbox = (status: string) => ({
      id: "0190a000-0000-7000-8000-0000000000a0",
      provider: "gmail",
      address: "school@example.com",
      connectedAt: "2026-12-18T15:30:00.000Z",
      status,
    });
    const list = { gmailAvailable: true, mailboxes: ["connected", "needsReconnect", "disconnected"].map(mailbox) };
    expect(ListMailboxesResponseSchema.parse(list)).toEqual(list);
    expect(ListMailboxesResponseSchema.safeParse({ gmailAvailable: true, mailboxes: [mailbox("gone")] }).success).toBe(false);
  });

  it("refuses an empty or overlong code or state", () => {
    expect(FinishGmailConnectRequestSchema.safeParse({ code: "c", state: "s" }).success).toBe(true);
    for (const input of [
      { code: "", state: "s" },
      { code: "c", state: "" },
      { code: "c".repeat(2049), state: "s" },
      { code: "c", state: "s".repeat(257) },
    ]) {
      expect(FinishGmailConnectRequestSchema.safeParse(input).success).toBe(false);
    }
  });

  it("refuses an unknown status or provider", () => {
    const mailbox = {
      id: "0190a000-0000-7000-8000-0000000000a0",
      provider: "gmail",
      address: "school@example.com",
      connectedAt: "2026-12-18T15:30:00.000Z",
      status: "connected",
    };
    expect(MailboxSchema.safeParse(mailbox).success).toBe(true);
    expect(MailboxSchema.safeParse({ ...mailbox, status: "paused" }).success).toBe(false);
    expect(MailboxSchema.safeParse({ ...mailbox, provider: "outlook" }).success).toBe(false);
  });

  it("refuses an over-long origin", () => {
    expect(StartGmailConnectRequestSchema.safeParse({ origin: "https://example.com" }).success).toBe(true);
    expect(StartGmailConnectRequestSchema.safeParse({ origin: "h".repeat(2049) }).success).toBe(false);
  });
});
