import type { Library } from "@maple/schema";
import { postMessage } from "./post-message.js";

export const chat: Library = { name: "chat", events: [], actions: [postMessage] };
