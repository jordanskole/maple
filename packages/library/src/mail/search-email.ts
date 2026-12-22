import { defineAction, MailIdsSchema, MAX_SEARCH_RESULTS, PERMISSIONS } from "@maple/schema";
import { z } from "zod";
import { MailboxParam, MailIdsOutput, SearchParam, toOutput } from "./params.js";

export const searchEmail = defineAction({
  type: "searchEmail",
  label: "Search email",
  description: "Finds the emails in one of your mailboxes that match a search. It gives how many and their ids, never what they say.",
  params: z.object({
    mailbox: MailboxParam,
    query: SearchParam,
    max: z.int().min(1).max(MAX_SEARCH_RESULTS).default(25).meta({ title: "Most to return" }),
  }),
  permission: PERMISSIONS.READ_MAIL_SELF,
  output: MailIdsOutput,
  async run({ mailbox, query, max }, { household }) {
    return toOutput(mailbox, MailIdsSchema.parse(await household.searchMail(mailbox, query, max)));
  },
});
