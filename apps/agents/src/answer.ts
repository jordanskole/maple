import { MAX_BODY_LENGTH, type FinalRunEvent, type MessagePostedData } from "@maple/schema";

/**
 * What a run leaves in the room, or null for nothing: a complete answer, or one that
 * stopped early, marked cut off. An early stop can leave the final without text, so it
 * falls back to what was streamed.
 */
export function answerToSave(final: FinalRunEvent, streamed: string): Pick<MessagePostedData, "body" | "cutOff"> | null {
  if (final.status !== "complete" && final.status !== "incomplete") return null;
  const text = final.text.trim() || (final.status === "incomplete" ? streamed.trim() : "");
  if (text === "") return null;
  const body = cutToFit(text);
  return final.status === "incomplete" || body !== text ? { body, cutOff: true } : { body };
}

function cutToFit(text: string): string {
  if (text.length <= MAX_BODY_LENGTH) return text;
  // The first half of a surrogate pair (an emoji, say) whose other half didn't fit goes too.
  return text.slice(0, MAX_BODY_LENGTH).replace(/[\uD800-\uDBFF]$/, "");
}
