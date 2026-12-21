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
  READ_MEMBER_HOUSEHOLD: "read:member@household",
  CREATE_MEMBER_HOUSEHOLD: "create:member@household",
  UPDATE_MEMBER_HOUSEHOLD: "update:member@household",
  REMOVE_MEMBER_HOUSEHOLD: "remove:member@household",
  ASSIGN_ROLE_HOUSEHOLD: "assign:role@household",
  READ_CALENDAR_HOUSEHOLD: "read:calendar@household",
  // One permission for adding, changing and cancelling, on purpose (calendar event spec); the approval flow may split it.
  UPDATE_CALENDAR_HOUSEHOLD: "update:calendar@household",
  UPDATE_HOUSEHOLD_HOUSEHOLD: "update:household@household",
  READ_APP_HOUSEHOLD: "read:app@household",
  CREATE_APP_HOUSEHOLD: "create:app@household",
  REMOVE_APP_HOUSEHOLD: "remove:app@household",
  READ_MAIL_SELF: "read:mail@self",
  READ_MAIL_OWNER: "read:mail@owner",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  "create:message@self": "Post a message in chat as yourself.",
  "read:automation@household": "See the household's automations.",
  "create:automation@household": "Create automations for the household.",
  "read:member@household": "See the household's people, their usernames and roles.",
  "create:member@household": "Add a person, or set up sign-in for one who has none.",
  "update:member@household": "Change a person's name or username, or reset their password.",
  "remove:member@household": "Remove or restore a person.",
  "assign:role@household": "Change which roles a person holds.",
  "read:calendar@household": "See the household's calendar.",
  "update:calendar@household": "Add, change and cancel things on the household's calendar.",
  "update:household@household": "Change the household's settings, such as its time zone.",
  "read:app@household": "See the apps registered in the household.",
  "create:app@household": "Register an app.",
  "remove:app@household": "Remove an app for everyone.",
  "read:mail@self": "Connect your own mailbox, and use it in automations.",
  "read:mail@owner": "For an agent with one owner: read that owner's connected mailboxes.",
};
