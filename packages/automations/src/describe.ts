import { describeSchedule, postMessage, registries, scheduleFired, ScheduleSettingsSchema, waitUntil } from "@maple/library";
import type { AutomationConfig, AutomationRun } from "@maple/schema";
import { describeDuration } from "./durations.js";
import { cardFields, durationFields, fieldNames, mailboxFields, roomFields } from "./settingsFields.js";

/** What people call a trigger or action: its label, or its type when the libraries don't have it. */
export function labelOf(kind: "event" | "action", type: string): string {
  return (kind === "event" ? registries.events : registries.actions).get(type)?.label ?? type;
}

/** The schedule an automation runs on; null when its trigger is something else. */
export function scheduleOf({ eventType, ...settings }: AutomationConfig["trigger"]) {
  if (eventType !== scheduleFired.type) return null;
  return ScheduleSettingsSchema.safeParse(settings).data ?? null;
}

/** `Every day at 8:00 AM, America/Chicago`, or the trigger's label when there are no words for it. */
export function describeTrigger(trigger: AutomationConfig["trigger"]): string {
  const schedule = scheduleOf(trigger);
  return schedule ? describeSchedule(schedule) : labelOf("event", trigger.eventType);
}

/** What started a run, or the trigger's label when there are no words for it. */
export function describeStart({ type, data }: AutomationRun["trigger"]): string {
  const fired = type === scheduleFired.type ? scheduleFired.data.safeParse(data).data : undefined;
  if (!fired) return `Started: ${labelOf("event", type)}`;
  return fired.manual ? "Started by hand" : "Started on schedule";
}

/** Never throws: a saved card may be one this version doesn't know. */
function describeCard(card: { blocks?: object[] } | null): string {
  const count = card?.blocks?.length ?? 0;
  return `a card with ${count} ${count === 1 ? "block" : "blocks"}`;
}

/**
 * An action's settings on one line: `Chicago, IL, fahrenheit`, or `1 minute` for a wait. `roomName` gives a chat room's
 * name, if it is known. A mailbox is only "a mailbox": its address is its owner's alone, and others see this line too.
 */
export function describeParams(
  { type, ...params }: AutomationConfig["actions"][number]["action"],
  roomName: (id: string) => string | undefined = () => undefined,
): string {
  if (type === waitUntil.type) {
    const until = ScheduleSettingsSchema.safeParse(params).data;
    return until ? describeSchedule(until) : waitUntil.label;
  }
  const schema = registries.actions.get(type)?.params;
  const durations = schema ? durationFields(schema) : [];
  const rooms = schema ? roomFields(schema) : [];
  const mailboxes = schema ? mailboxFields(schema) : [];
  const cards = schema ? cardFields(schema) : [];
  // In the form's order, whichever was filled in first.
  const names = new Set([...(schema ? fieldNames(schema) : []), ...Object.keys(params)]);
  return [...names]
    .filter((name) => params[name] !== undefined)
    .map((name) => {
      const value = params[name];
      if (durations.includes(name) && typeof value === "number") return describeDuration(value);
      if (rooms.includes(name)) return roomName(String(value)) ?? "a chat room";
      if (mailboxes.includes(name)) return "a mailbox";
      if (cards.includes(name) && typeof value === "object") return describeCard(value);
      return typeof value === "object" ? JSON.stringify(value) : String(value);
    })
    .join(", ");
}

/** What a finished action did, when its result is only an id; null when the result speaks for itself. */
export function describeOutcome(type: string): string | null {
  return type === postMessage.type ? "Posted the message" : null;
}

/** In the automation's own time zone; without one, in the browser's, and the text says which that is. */
export function formatTime(iso: string, timeZone?: string, style: "full" | "time" = "full"): string {
  const day = style === "full" ? ({ weekday: "short", month: "short", day: "numeric" } as const) : {};
  const zone = timeZone ? { timeZone } : ({ timeZoneName: "short" } as const);
  return new Intl.DateTimeFormat("en-US", { ...day, hour: "numeric", minute: "2-digit", ...zone }).format(new Date(iso));
}

/** `0.4s`, `5m`, `2h 10m`. */
export function formatDuration(from: string, to: string): string {
  // To a tenth first, so 59.96 seconds is a minute and not "60.0s".
  const seconds = Math.round(Math.max(0, Date.parse(to) - Date.parse(from)) / 100) / 10;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
}
