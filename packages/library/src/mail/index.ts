import type { Library } from "@maple/schema";
import { getNewEmail } from "./get-new-email.js";
import { searchEmail } from "./search-email.js";

/** Reading the saver's own Gmail. Every result is ids and counts only. */
export const mail: Library = { name: "mail", events: [], actions: [searchEmail, getNewEmail] };
export { getNewEmail, searchEmail };
