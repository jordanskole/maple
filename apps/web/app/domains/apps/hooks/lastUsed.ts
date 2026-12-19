const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat("en-US");
const onDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

/**
 * When an app last acted for this person, in words. The API writes the time at most every 15 minutes, so it can be that
 * much older than the last use. The words are therefore no finer than an hour.
 */
export function lastUsed(lastUsedAt: string | null, now = new Date()): string {
  if (lastUsedAt === null) return "Never used";
  const at = new Date(lastUsedAt);
  const elapsed = now.getTime() - at.getTime();
  if (elapsed < HOUR) return "Used in the last hour";
  if (elapsed < DAY) return `Used about ${relative.format(-Math.floor(elapsed / HOUR), "hour")}`;
  if (elapsed < 30 * DAY) return `Used about ${relative.format(-Math.floor(elapsed / DAY), "day")}`;
  return `Last used ${onDate.format(at)}`;
}
