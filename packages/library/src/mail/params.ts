import { isSafeSearch, SETTING_FORMATS, type MailIds } from "@maple/schema";
import { z } from "zod";

/** One of the saver's own mailboxes. The API checks it is theirs when it saves, and the runner at every run. */
export const MailboxParam = z.uuid().meta({ title: "Mailbox", format: SETTING_FORMATS.mailbox });

const ABOUT_SEARCH =
  "What you would type in Gmail's search box, such as from:school.example has:attachment. Google's list of what it understands: " +
  "https://support.google.com/mail/answer/7190. Unlike Gmail itself, it doesn't match your other addresses (aliases) or search " +
  "whole conversations, and a plain date such as after:2026/12/01 means midnight Pacific time. Use OR rather than curly braces. " +
  "People who can see this automation can read the search.";

/**
 * A Gmail search, trimmed so a blank one is refused, and refused at save as at run when its brackets or quotes don't close. Curly braces are refused first,
 * in their own words: the Search field offers "Insert a result", which puts in `{{…}}`, and a search is never filled. Gmail's own
 * `{a b}` (either of) is refused too, since `isSafeSearch` doesn't read braces; OR does the same.
 */
const Search = z
  .string()
  .trim()
  .min(1, "Enter a search")
  .max(500)
  .refine((q) => !q.includes("{{") && !q.includes("}}"), { message: "A search can't use results from earlier steps.", abort: true })
  .refine((q) => !q.includes("{") && !q.includes("}"), { message: "Use OR rather than curly braces in a search.", abort: true })
  .refine(isSafeSearch, "Check the brackets and quotes in this search");

export const SearchParam = Search.meta({ title: "Search", description: ABOUT_SEARCH });
export const OptionalSearchParam = Search.optional().meta({
  title: "Search (optional)",
  description: `Leave it empty for every new email. ${ABOUT_SEARCH}`,
});

/** What both actions return. Ids only: the run log is kept for good and others in the household can read it. */
export const MailIdsOutput = z.object({
  count: z.number().meta({ title: "How many" }),
  hasMore: z.boolean().meta({ title: "More than returned" }),
  // Once, not on each email, so the most emails stay under the run log's 32 KB.
  mailboxId: z.uuid().meta({ title: "Mailbox" }),
  emails: z.array(z.object({ messageId: z.string().meta({ title: "Message id" }) })).meta({ title: "Emails" }),
});

export function toOutput(mailboxId: string, { ids, hasMore }: MailIds): z.output<typeof MailIdsOutput> {
  return { count: ids.length, hasMore, mailboxId, emails: ids.map((messageId) => ({ messageId })) };
}
