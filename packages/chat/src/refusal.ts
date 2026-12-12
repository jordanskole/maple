/**
 * Why chat said no. "not-found" also covers a room the caller can't read, so they never
 * learn that it exists. "not-joined" is only for a room they can read.
 */
export class ChatRefusal extends Error {
  readonly reason: "not-found" | "not-joined";

  constructor(reason: "not-found" | "not-joined") {
    super(`Chat refused: ${reason}`);
    this.name = "ChatRefusal";
    this.reason = reason;
  }
}
