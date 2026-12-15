import { createRegistries, type Library, type Registries } from "@maple/schema";
import { calendar } from "./calendar/index.js";
import { core } from "./core/index.js";
import { weather } from "./weather/index.js";

export * from "./core/schedule.js";
export { appointmentConfirmed } from "./calendar/index.js";
export { calendar, core, weather };

/** Every library Maple ships. Adding one here is all it takes to install it. */
export const libraries: readonly Library[] = [core, weather];

/** What an automation may use: the builder's pickers, the API's check and the runner all read this. */
export const registries: Registries = createRegistries(libraries);
