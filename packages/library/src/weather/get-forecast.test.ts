import type { ActionContext } from "@maple/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHICAGO_FORECAST, CHICAGO_PLACE } from "./fixtures/chicago.js";
import { getForecast } from "./get-forecast.js";

const UNAVAILABLE = "The weather service didn't answer. Try again later.";
const params = { place: "Chicago, IL", units: "fahrenheit" as const };
const run = (input: typeof params | { place: string; units: "celsius" } = params) => getForecast.run!(input, {} as ActionContext);

/** Answer the place search, then the forecast. Returns the URLs asked for. */
function answer(place: unknown, forecast: unknown = CHICAGO_FORECAST): URL[] {
  const urls: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL | string) => {
    urls.push(new URL(url));
    return Response.json(urls.length === 1 ? place : forecast);
  });
  return urls;
}
const daily = (over: Partial<Record<keyof typeof CHICAGO_FORECAST.daily, unknown[]>>) => ({ ...CHICAGO_FORECAST, daily: { ...CHICAGO_FORECAST.daily, ...over } });

afterEach(() => vi.unstubAllGlobals());

describe("getForecast", () => {
  it("returns today's forecast with a one-line summary", async () => {
    answer(CHICAGO_PLACE);
    expect(await run()).toEqual({
      place: "Chicago, Illinois",
      high: 56,
      low: 36,
      units: "fahrenheit",
      conditions: "drizzle",
      precipitationChance: 32,
      summary: "Chicago, Illinois: high 56°, low 36°, drizzle, 32% chance of rain",
    });
  });

  it("looks the place up, then asks for that spot in the chosen units", async () => {
    const urls = answer(CHICAGO_PLACE);
    await run({ place: "Chicago, IL", units: "celsius" });
    expect(urls[0]!.origin).toBe("https://geocoding-api.open-meteo.com");
    expect(urls[0]!.searchParams.get("name")).toBe("Chicago, IL");
    expect(urls[1]!.origin).toBe("https://api.open-meteo.com");
    expect(Object.fromEntries(urls[1]!.searchParams)).toMatchObject({ latitude: "41.85003", longitude: "-87.65005", temperature_unit: "celsius", timezone: "auto", forecast_days: "1" });
  });

  it("says when it can't find the place", async () => {
    answer({ generationtime_ms: 0.1 });
    await expect(run({ place: "Nowhereville", units: "celsius" })).rejects.toThrow('Couldn\'t find a place called "Nowhereville".');
  });

  it.each<[string, () => Promise<Response>]>([
    ["an HTTP error", async () => new Response("{}", { status: 500 })],
    ["no connection", async () => Promise.reject(new TypeError("fetch failed"))],
    ["a timeout", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["a page that isn't JSON", async () => new Response("<html>")],
    ["an unexpected body", async () => Response.json({ results: "nope" })],
  ])("gives a readable reason on %s", async (_name, respond) => {
    vi.stubGlobal("fetch", respond);
    await expect(run()).rejects.toThrow(UNAVAILABLE);
  });

  it("gives the same reason when only the forecast is wrong", async () => {
    answer(CHICAGO_PLACE, { daily: { weather_code: [] } });
    await expect(run()).rejects.toThrow(UNAVAILABLE);
  });

  it("gives each request 10 seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const signals: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: URL, init?: RequestInit) => {
      signals.push(init?.signal);
      return Response.json(signals.length === 1 ? CHICAGO_PLACE : CHICAGO_FORECAST);
    });
    await run();
    expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
    expect(signals).toEqual(timeout.mock.results.map((result) => result.value));
    timeout.mockRestore();
  });

  it.each(["weather_code", "temperature_2m_max", "temperature_2m_min"] as const)("says there is no forecast when %s is empty", async (name) => {
    answer(CHICAGO_PLACE, daily({ [name]: [null] }));
    await expect(run()).rejects.toThrow("There is no forecast for Chicago, Illinois today.");
  });

  it.each([
    [{ name: "Oslo", country: "Norway" }, "Oslo, Norway"],
    [{ name: "Singapore", country: "Singapore" }, "Singapore"],
    [{ name: "Atlantis" }, "Atlantis"],
  ])("names %j as %s", async (place, name) => {
    answer({ results: [{ ...place, latitude: 1, longitude: 2 }] });
    expect((await run()).place).toBe(name);
  });

  it("leaves the chance of rain out when there is none to give", async () => {
    answer(CHICAGO_PLACE, daily({ precipitation_probability_max: [null] }));
    expect(await run()).toMatchObject({ precipitationChance: null, summary: "Chicago, Illinois: high 56°, low 36°, drizzle" });
  });

  it.each([
    [75, "heavy snow, 32% chance of snow"],
    [86, "heavy snow showers, 32% chance of snow"],
    [61, "light rain, 32% chance of rain"],
    [95, "thunderstorms, 32% chance of rain"],
    [2, "partly cloudy, 32% chance of precipitation"],
    [1234, "unknown conditions, 32% chance of precipitation"],
  ])("says what may fall only when weather code %i tells it", async (code, end) => {
    answer(CHICAGO_PLACE, daily({ weather_code: [code] }));
    expect((await run()).summary).toBe(`Chicago, Illinois: high 56°, low 36°, ${end}`);
  });

  it("still answers for a weather code it does not know", async () => {
    answer(CHICAGO_PLACE, daily({ weather_code: [1234] }));
    expect((await run()).conditions).toBe("unknown conditions");
  });
});

describe("getForecast's settings", () => {
  it("need a place, and default to fahrenheit", () => {
    expect(getForecast.params.parse({ place: " Chicago " })).toEqual({ place: "Chicago", units: "fahrenheit" });
    expect(getForecast.params.safeParse({ place: "  " }).success).toBe(false);
    expect(getForecast.params.safeParse({ place: "x".repeat(101) }).success).toBe(false);
  });

  it("say where the place is sent", () => {
    expect(getForecast.params.shape.place.meta()?.description).toBe("A town, “town, state” or postcode. It is sent to Open-Meteo.com.");
  });

  it("credit Open-Meteo, as its licence asks", () => {
    expect(getForecast.description).toBe("Today's forecast for a place. Weather data by Open-Meteo.com (CC BY 4.0).");
  });
});
