import { describeSchedule, scheduleFired, ScheduleSettingsSchema } from "@maple/library";
import type { AutomationConfig } from "@maple/schema";

/** The schedule an automation runs on; null when its trigger is something else. */
export function scheduleOf({ eventType, ...settings }: AutomationConfig["trigger"]) {
  if (eventType !== scheduleFired.type) return null;
  return ScheduleSettingsSchema.safeParse(settings).data ?? null;
}

/** `Every day at 8:00 AM, America/Chicago`, or the event's type when there are no words for it. */
export function describeTrigger(trigger: AutomationConfig["trigger"]): string {
  const schedule = scheduleOf(trigger);
  return schedule ? describeSchedule(schedule) : trigger.eventType;
}

/** An action's settings on one line: `Chicago, IL, fahrenheit`. */
export function describeParams({ type: _type, ...params }: { type: string } & Record<string, unknown>): string {
  return Object.values(params)
    .map((value) => (typeof value === "object" ? JSON.stringify(value) : String(value)))
    .join(", ");
}

/** In the automation's own time zone, or the browser's when it has none. */
export function formatTime(iso: string, timeZone?: string, style: "full" | "time" = "full"): string {
  const day = style === "full" ? ({ weekday: "short", month: "short", day: "numeric" } as const) : {};
  return new Intl.DateTimeFormat("en-US", { ...day, hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

/** `0.4s`, `5m`, `2h 10m`. */
export function formatDuration(from: string, to: string): string {
  const seconds = Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000);
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
}
