import { createRegistries, type Library, type Registries } from "@maple/schema";
import { calendar } from "./calendar/index.js";
import { chat } from "./chat/index.js";
import { core } from "./core/index.js";
import { mail } from "./mail/index.js";
import { weather } from "./weather/index.js";

export * from "./core/schedule.js";
export { waitUntil } from "./core/wait-until.js";
export { appointmentConfirmed } from "./calendar/index.js";
export { postMessage, type CardParams } from "./chat/post-message.js";
export { getNewEmail, searchEmail } from "./mail/index.js";
export { calendar, chat, core, mail, weather };

/** Every library Maple ships. Adding one here is all it takes to install it. */
export const libraries: readonly Library[] = [core, weather, calendar, chat, mail];

/** What an automation may use: the builder's pickers, the API's check and the runner all read this. */
export const registries: Registries = createRegistries(libraries);
