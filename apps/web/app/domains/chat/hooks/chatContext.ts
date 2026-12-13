import { createContext } from "react";
import type { ChatStore } from "../store/chatStore";
import type { Answers } from "./useAnswers";

/** What is written and not sent yet, by place, in memory only. It outlives the page it is written on. */
export type Drafts = { get: (place: string) => string | undefined; set: (place: string, text: string) => void };

/** One member's chat. The value stays the same while they are signed in, so what reads it re-renders only for what it asks for. */
export const ChatContext = createContext<{ store: ChatStore; answers: Answers; drafts: Drafts } | null>(null);
