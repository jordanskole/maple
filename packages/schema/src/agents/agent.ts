import { z } from "zod";
import { PrincipalIdSchema } from "../identity/principal.js";

/** A short, lowercase name an agent is addressed by in chat, such as `maple`. */
export const AgentHandleSchema = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);

export const AgentConfigSchema = z.object({
  systemPrompt: z.string().min(1),
  model: z.discriminatedUnion("provider", [
    z.object({
      provider: z.literal("bedrock"),
      modelId: z.string().min(1),
      region: z.string().min(1).optional(),
    }),
  ]),
  reasoning: z.object({ effort: z.enum(["low", "medium", "high"]) }).optional(),
});
export type AgentConfig = z.infer<typeof AgentConfigSchema>;

/** An agent's definition. Its behaviour lives in immutable versions, not here. */
export const AgentSchema = z.object({
  id: PrincipalIdSchema,
  householdId: z.uuid(),
  ownerIds: z
    .array(PrincipalIdSchema)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, { message: "ownerIds must not repeat an owner" }),
  handle: AgentHandleSchema,
  displayName: z.string().min(1),
  permissions: z.array(z.string()),
});
export type Agent = z.infer<typeof AgentSchema>;
