/**
 * Why chat said no. "not-found" also covers a room the caller can't read, so they never
 * learn that it exists. "not-joined" is only for a room they can read.
 */
export type ChatRefusalReason = "not-found" | "not-joined";

export class ChatRefusal extends Error {
  constructor(readonly reason: ChatRefusalReason) {
    super(`Chat refused: ${reason}`);
    this.name = "ChatRefusal";
  }
}
