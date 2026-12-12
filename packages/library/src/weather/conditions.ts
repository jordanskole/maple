/** WMO weather codes, as Open-Meteo documents them, in everyday words. */
const CONDITIONS: Record<number, string> = {
  0: "clear",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "freezing fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  56: "light freezing drizzle",
  57: "freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "light freezing rain",
  67: "heavy freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light showers",
  81: "showers",
  82: "heavy showers",
  85: "light snow showers",
  86: "heavy snow showers",
  95: "thunderstorms",
  96: "thunderstorms with hail",
  97: "heavy thunderstorms",
  99: "thunderstorms with heavy hail",
};

export function describeConditions(code: number): string {
  return CONDITIONS[code] ?? "unknown conditions";
}

const SNOW = new Set([71, 73, 75, 77, 85, 86]);

/** What a chance of precipitation is a chance of. Codes from 51 up are all rain of some kind, apart from snow. */
export function describePrecipitation(code: number): "rain" | "snow" | "precipitation" {
  if (SNOW.has(code)) return "snow";
  return code >= 51 && code in CONDITIONS ? "rain" : "precipitation";
}
