import type { Library } from "@maple/schema";
import { getForecast } from "./get-forecast.js";

export const weather: Library = { name: "weather", events: [], actions: [getForecast] };
