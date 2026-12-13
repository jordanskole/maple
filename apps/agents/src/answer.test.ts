import { MAX_BODY_LENGTH, MessageBodySchema, type FinalRunEvent } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { answerToSave } from "./answer.js";

const final = (status: FinalRunEvent["status"], text: string): FinalRunEvent => ({ v: 1, type: "final", status, text });

describe("answerToSave", () => {
  it("keeps a complete answer's final text, trimmed", () => {
    expect(answerToSave(final("complete", " Hello \n"), "Hel")).toEqual({ body: "Hello" });
  });

  it("marks an incomplete answer cut off, from the stream only when the final has no text", () => {
    expect(answerToSave(final("incomplete", "Final"), "Streamed")).toEqual({ body: "Final", cutOff: true });
    expect(answerToSave(final("incomplete", " \n"), "Streamed ")).toEqual({ body: "Streamed", cutOff: true });
  });

  it("saves nothing for a blocked, cancelled or failed run", () => {
    for (const status of ["blocked", "cancelled", "error"] as const) {
      expect(answerToSave(final(status, "Text"), "Streamed"), status).toBeNull();
    }
  });

  it("saves nothing for an answer that is only white space", () => {
    expect(answerToSave(final("complete", " \n "), "Streamed")).toBeNull();
    expect(answerToSave(final("incomplete", ""), " \n ")).toBeNull();
  });

  it("cuts an answer at the longest a message may be", () => {
    const longest = "x".repeat(MAX_BODY_LENGTH);
    expect(answerToSave(final("complete", `  ${longest}  `), "")).toEqual({ body: longest });
    expect(answerToSave(final("complete", `${longest}y`), "")).toEqual({ body: longest, cutOff: true });
  });

  it("doesn't split an emoji at the cut", () => {
    const start = "x".repeat(MAX_BODY_LENGTH - 1);
    const saved = answerToSave(final("complete", `${start}🎉`), "");
    expect(saved).toEqual({ body: start, cutOff: true });
    expect(MessageBodySchema.safeParse(saved?.body).success).toBe(true);
    const whole = `${"x".repeat(MAX_BODY_LENGTH - 2)}🎉`;
    expect(answerToSave(final("complete", `${whole}y`), "")).toEqual({ body: whole, cutOff: true });
  });
});
