/** Open-Meteo's answers for "Chicago, IL" on 2026-12-12, trimmed to a few of the fields it sends. */
export const CHICAGO_PLACE = {
  results: [
    { id: 4887398, name: "Chicago", latitude: 41.85003, longitude: -87.65005, country_code: "US", timezone: "America/Chicago", country: "United States", admin1: "Illinois" },
  ],
  generationtime_ms: 0.18918514,
};

export const CHICAGO_FORECAST = {
  latitude: 41.85271,
  longitude: -87.65361,
  timezone: "America/Chicago",
  daily_units: { time: "iso8601", weather_code: "wmo code", temperature_2m_max: "°F", temperature_2m_min: "°F", precipitation_probability_max: "%" },
  daily: { time: ["2026-12-12"], weather_code: [53], temperature_2m_max: [56.1], temperature_2m_min: [35.5], precipitation_probability_max: [32] },
};
