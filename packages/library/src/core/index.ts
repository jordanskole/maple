import type { Library } from "@maple/schema";
import { scheduleFired } from "./schedule.js";
import { waitUntil } from "./wait-until.js";
import { wait } from "./wait.js";

export const core: Library = { name: "core", events: [scheduleFired], actions: [wait, waitUntil] };
