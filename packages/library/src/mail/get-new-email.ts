import { defineAction, MailIdsSchema, MAX_MAIL_IDS, PERMISSIONS } from "@maple/schema";
import { z } from "zod";
import { MailboxParam, MailIdsOutput, OptionalSearchParam, toOutput } from "./params.js";

export const getNewEmail = defineAction({
  type: "getNewEmail",
  label: "Get new email",
  description:
    `Finds the emails that arrived in one of your mailboxes since this automation last ran without a problem (the day before, the first time), up to ${MAX_MAIL_IDS}. It gives how many and their ids, never what they say.`,
  params: z.object({ mailbox: MailboxParam, query: OptionalSearchParam }),
  permission: PERMISSIONS.READ_MAIL_SELF,
  output: MailIdsOutput,
  async run({ mailbox, query }, { household }) {
    return toOutput(mailbox, MailIdsSchema.parse(await household.newMail(mailbox, query)));
  },
});
