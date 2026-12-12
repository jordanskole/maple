import { z } from "zod";
import { HouseholdRoleSchema } from "../identity/roles.js";

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{1,31}$/, "Use 2 to 32 letters, digits, dots, dashes or underscores");
export type Username = z.infer<typeof UsernameSchema>;

export const DisplayNameSchema = z.string().trim().min(1, "Enter a name").max(60, "Use 60 characters or fewer");
export type DisplayName = z.infer<typeof DisplayNameSchema>;

const RoleIdsSchema = z
  .array(z.uuid())
  .min(1, "Choose at least one role")
  .refine((ids) => new Set(ids).size === ids.length, "Each role can be chosen once");

/** The signed-in member, as the API describes them. */
export const MeSchema = z.object({
  memberId: z.uuid(),
  householdId: z.uuid(),
  displayName: z.string(),
  roleNames: z.array(z.string()),
  permissions: z.array(z.string()),
});
export type Me = z.infer<typeof MeSchema>;

/** The signed-in member in the app. Role names are left out: access is checked by permission only. */
export const SessionSchema = MeSchema.omit({ roleNames: true });
export type Session = z.infer<typeof SessionSchema>;

export const TeamMemberSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  roles: z.array(HouseholdRoleSchema),
  account: z.object({ username: z.string().nullable() }).nullable(),
  removedAt: z.iso.datetime().nullable(),
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const CreateMemberRequestSchema = z.object({
  displayName: DisplayNameSchema,
  username: UsernameSchema,
  email: z.email().optional(),
  roleIds: RoleIdsSchema,
});
export type CreateMemberRequest = z.infer<typeof CreateMemberRequestSchema>;

/**
 * How the message starts when a person was added but their sign-in failed (a 409 or a 500). They are listed without a
 * sign-in, so the way on is to set one up, not to add them again.
 */
export const ADDED_WITHOUT_SIGN_IN = "They were added, but sign-in isn't set up yet.";

export const SetUpSignInRequestSchema = z.object({
  username: UsernameSchema,
  email: z.email().optional(),
});
export type SetUpSignInRequest = z.infer<typeof SetUpSignInRequestSchema>;

export const RenameMemberRequestSchema = z.object({ displayName: DisplayNameSchema });
export type RenameMemberRequest = z.infer<typeof RenameMemberRequestSchema>;

export const SetUsernameRequestSchema = z.object({ username: UsernameSchema });
export type SetUsernameRequest = z.infer<typeof SetUsernameRequestSchema>;

export const AssignRolesRequestSchema = z.object({ roleIds: RoleIdsSchema });
export type AssignRolesRequest = z.infer<typeof AssignRolesRequestSchema>;

/** Returned once, when a password is generated. */
export const CredentialsResponseSchema = z.object({
  member: TeamMemberSchema,
  username: z.string(),
  password: z.string(),
});
export type CredentialsResponse = z.infer<typeof CredentialsResponseSchema>;
