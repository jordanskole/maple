import { z } from "zod";

// Open-Meteo: no key, free for non-commercial use up to 10,000 calls a day, data under CC BY 4.0.
const PLACES_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 10_000;

const PlacesSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        admin1: z.string().optional(),
        country: z.string().optional(),
      }),
    )
    .optional(),
});
export type Place = NonNullable<z.infer<typeof PlacesSchema>["results"]>[number];

const day = <T extends z.ZodType>(value: T) => z.tuple([value], z.unknown());
const ForecastSchema = z.object({
  daily: z.object({
    weather_code: day(z.number().nullable()),
    temperature_2m_max: day(z.number().nullable()),
    temperature_2m_min: day(z.number().nullable()),
    precipitation_probability_max: day(z.number().nullable()),
  }),
});

async function get<T>(url: string, query: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  try {
    const response = await fetch(new URL(`?${new URLSearchParams(query)}`, url), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return schema.parse(await response.json());
  } catch (cause) {
    throw new Error("The weather service didn't answer. Try again later.", { cause });
  }
}

/** The best match for a town, "town, state" or postcode; null when there is none. */
export async function findPlace(name: string): Promise<Place | null> {
  const { results } = await get(PLACES_URL, { name, count: "1" }, PlacesSchema);
  return results?.[0] ?? null;
}

/** Today's forecast, where "today" is the date at that place; null when the service has none. */
export async function forecastFor(place: Place, units: "fahrenheit" | "celsius") {
  const { daily } = await get(
    FORECAST_URL,
    {
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      temperature_unit: units,
      timezone: "auto",
      forecast_days: "1",
    },
    ForecastSchema,
  );
  const [code, high, low] = [daily.weather_code[0], daily.temperature_2m_max[0], daily.temperature_2m_min[0]];
  if (code === null || high === null || low === null) return null;
  return {
    code,
    high: Math.round(high),
    low: Math.round(low),
    precipitationChance: daily.precipitation_probability_max[0],
  };
}
