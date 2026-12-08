/**
 * The permission catalog: the single list every part of the system checks against.
 *
 * Written by hand. An identity provider is configured from this list, never the
 * other way round. Add a permission here, with a description, before using it.
 */
export const PERMISSIONS = {
  CREATE_MESSAGE_SELF: "create:message@self",
  READ_AUTOMATION_HOUSEHOLD: "read:automation@household",
  CREATE_AUTOMATION_HOUSEHOLD: "create:automation@household",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  "create:message@self": "Post a message in chat as yourself.",
  "read:automation@household": "See the household's automations.",
  "create:automation@household": "Create automations for the household.",
};
