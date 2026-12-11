import { z } from "zod";

/** A principal is anything that can author a message or act: a member or an agent. */
export const PrincipalIdSchema = z.uuid();
export type PrincipalId = z.infer<typeof PrincipalIdSchema>;

export const PRINCIPAL_KINDS = ["member", "agent"] as const;
export const PrincipalKindSchema = z.enum(PRINCIPAL_KINDS);
export type PrincipalKind = z.infer<typeof PrincipalKindSchema>;
