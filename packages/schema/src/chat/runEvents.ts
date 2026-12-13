import { z } from "zod";
import { AgentHandleSchema } from "../agents/agent.js";
import { PrincipalIdSchema } from "../identity/principal.js";
import { MessageSchema } from "./message.js";

/**
 * The public stream an agent run sends to the browser over SSE. Every event
 * carries a version so the wire format can evolve.
 */
export const RunEventSchema = z.discriminatedUnion("type", [
  z.object({ v: z.literal(1), type: z.literal("text"), text: z.string() }),
  z.object({
    v: z.literal(1),
    type: z.literal("tool"),
    callId: z.number().int(),
    name: z.string(),
    status: z.enum(["started", "succeeded", "failed"]),
  }),
  z.object({ v: z.literal(1), type: z.literal("redact"), text: z.string() }),
  z.object({
    v: z.literal(1),
    type: z.literal("final"),
    status: z.enum(["complete", "incomplete", "blocked", "cancelled", "error"]),
    text: z.string(),
    agentVersionId: z.uuid().optional(),
    /** The message the answer was saved as; absent when nothing was saved. */
    messageId: z.uuid().optional(),
  }),
]);

export type RunEvent = z.infer<typeof RunEventSchema>;
export type FinalRunEvent = Extract<RunEvent, { type: "final" }>;

/** Ask an agent to answer a stored message. The runner reads the room itself. */
export const StartAnswerRequestSchema = z.object({
  agentId: PrincipalIdSchema,
  roomId: z.uuid(),
  messageId: z.uuid(),
});
export type StartAnswerRequest = z.infer<typeof StartAnswerRequestSchema>;

export const StartRunRequestSchema = z.union([
  StartAnswerRequestSchema,
  // The earlier shape, where the browser sends the history: until the chat screen asks by message.
  z.object({
    agentId: PrincipalIdSchema,
    messages: z.array(MessageSchema).min(1).max(50),
  }),
]);
export type StartRunRequest = z.infer<typeof StartRunRequestSchema>;

export const StartRunResponseSchema = z.object({ runId: z.string().min(1) });
export type StartRunResponse = z.infer<typeof StartRunResponseSchema>;

export const AgentSummarySchema = z.object({
  id: PrincipalIdSchema,
  handle: AgentHandleSchema,
  displayName: z.string(),
});
export type AgentSummary = z.infer<typeof AgentSummarySchema>;
