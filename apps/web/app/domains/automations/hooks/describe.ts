import { describeSchedule, registries, scheduleFired, ScheduleSettingsSchema } from "@maple/library";
import type { AutomationConfig, AutomationRun } from "@maple/schema";
import { describeDuration } from "./durations";
import { settingsFields } from "./settingsFields";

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

/** An action's settings on one line: `Chicago, IL, fahrenheit`, or `1 minute` for a wait. */
export function describeParams({ type, ...params }: { type: string } & Record<string, unknown>): string {
  const schema = registries.actions.get(type)?.params;
  const durations = new Set(schema ? settingsFields(schema).filter((field) => field.input === "duration").map((field) => field.name) : []);
  return Object.entries(params)
    .map(([name, value]) => {
      if (durations.has(name) && typeof value === "number") return describeDuration(value);
      return typeof value === "object" ? JSON.stringify(value) : String(value);
    })
    .join(", ");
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
