import { FinishGmailConnectRequestSchema, PERMISSIONS, StartGmailConnectRequestSchema } from "@maple/schema";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import { disconnectOwnMailbox, finishGmailConnect, listOwnMailboxes, startGmailConnect, type MailboxDeps } from "./mailboxes.js";

/**
 * The caller's own mailboxes. No connected app may call any of these: the `"signed-in"` ones have no `apps` mark, and
 * no app scope is a mail permission. Listing and disconnecting need only a sign-in, so someone who lost
 * `read:mail@self` can still see and disconnect what they connected.
 */
export const MAILBOX_ROUTES: ApiRoute<MailboxDeps>[] = [
  {
    method: "GET",
    path: "/v1/mailboxes",
    guard: "signed-in",
    handler: async (c, deps) => c.json(await listOwnMailboxes(deps, c.get("caller"))),
  },
  {
    method: "POST",
    path: "/v1/mailboxes/gmail/start",
    guard: [PERMISSIONS.READ_MAIL_SELF],
    handler: async (c, deps) => {
      const { origin } = await readBody(c, StartGmailConnectRequestSchema);
      const started = await startGmailConnect(deps, c.get("caller"), origin);
      // It carries the state: nothing on the way may keep a copy.
      c.header("Cache-Control", "no-store");
      return c.json(started);
    },
  },
  {
    method: "POST",
    path: "/v1/mailboxes/gmail/finish",
    guard: [PERMISSIONS.READ_MAIL_SELF],
    handler: async (c, deps) => {
      const input = await readBody(c, FinishGmailConnectRequestSchema);
      const finished = await finishGmailConnect(deps, c.get("caller"), input);
      c.header("Cache-Control", "no-store");
      return c.json(finished);
    },
  },
  {
    method: "DELETE",
    path: "/v1/mailboxes/:id",
    guard: "signed-in",
    handler: async (c, deps) => c.json(await disconnectOwnMailbox(deps, c.get("caller"), targetId(c))),
  },
];
