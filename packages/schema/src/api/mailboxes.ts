import { z } from "zod";

/** `needsReconnect`: Google refused the token. `disconnected`: the person disconnected it; it still names its address. */
export const MailboxStatusSchema = z.enum(["connected", "needsReconnect", "disconnected"]);
export type MailboxStatus = z.infer<typeof MailboxStatusSchema>;

/**
 * A mail account the caller connected. It is theirs alone: nobody else is ever shown it.
 * `provider` and `status` are closed on purpose: a new value needs the web app released before the API sends it.
 */
export const MailboxSchema = z.object({
  id: z.uuid(),
  provider: z.literal("gmail"),
  address: z.string(),
  connectedAt: z.iso.datetime(),
  status: MailboxStatusSchema,
});
export type Mailbox = z.infer<typeof MailboxSchema>;

/**
 * `GET /v1/mailboxes`: the caller's own, disconnected ones included. `gmailAvailable` is whether the caller can connect
 * Gmail now: false without `read:mail@self`, and when no Google client is set up or it couldn't be read.
 */
export const ListMailboxesResponseSchema = z.object({ gmailAvailable: z.boolean(), mailboxes: z.array(MailboxSchema) });
export type ListMailboxesResponse = z.infer<typeof ListMailboxesResponseSchema>;

/** `POST /v1/mailboxes/gmail/start`: the calling page's origin, which Google sends the browser back to. */
export const StartGmailConnectRequestSchema = z.object({ origin: z.string().max(2048) });
export type StartGmailConnectRequest = z.infer<typeof StartGmailConnectRequestSchema>;

/** Google's address to go to. */
export const StartGmailConnectResponseSchema = z.object({ url: z.url() });
export type StartGmailConnectResponse = z.infer<typeof StartGmailConnectResponseSchema>;

/** `POST /v1/mailboxes/gmail/finish`: what Google sent back to `/connections/gmail`. */
export const FinishGmailConnectRequestSchema = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(256) });
export type FinishGmailConnectRequest = z.infer<typeof FinishGmailConnectRequestSchema>;

/** The answer to finishing a connection and to `DELETE /v1/mailboxes/:id`: the mailbox as it is now. */
export const MailboxResponseSchema = z.object({ mailbox: MailboxSchema });
export type MailboxResponse = z.infer<typeof MailboxResponseSchema>;
