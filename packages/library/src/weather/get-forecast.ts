import { defineAction } from "@maple/schema";
import { z } from "zod";
import { describeConditions, describePrecipitation } from "./conditions.js";
import { findPlace, forecastFor, type Place } from "./open-meteo.js";

const UnitsSchema = z.enum(["fahrenheit", "celsius"]);

/** `Chicago, Illinois`, so a wrong match shows in the log. */
function placeName({ name, admin1, country }: Place): string {
  const region = admin1 ?? country;
  return region && region !== name ? `${name}, ${region}` : name;
}

export const getForecast = defineAction({
  type: "getForecast",
  label: "Get the forecast",
  description: "Today's forecast for a place. Weather data by Open-Meteo.com (CC BY 4.0).",
  params: z.object({
    place: z.string().trim().min(1, "Enter a place").max(100).meta({ title: "Place", description: "A town, “town, state” or postcode. It is sent to Open-Meteo.com." }),
    units: UnitsSchema.default("fahrenheit").meta({ title: "Units" }),
  }),
  permission: "create:automation@household",
  output: z.object({
    place: z.string().meta({ title: "Place" }),
    high: z.number().meta({ title: "High" }),
    low: z.number().meta({ title: "Low" }),
    units: UnitsSchema.meta({ title: "Units" }),
    conditions: z.string().meta({ title: "Conditions" }),
    precipitationChance: z.number().nullable().meta({ title: "Chance of rain" }),
    summary: z.string().meta({ title: "Summary" }),
  }),
  async run({ place: name, units }) {
    const found = await findPlace(name);
    if (!found) throw new Error(`Couldn't find a place called "${name}".`);
    const place = placeName(found);
    const forecast = await forecastFor(found, units);
    if (!forecast) throw new Error(`There is no forecast for ${place} today.`);

    const { code, high, low, precipitationChance } = forecast;
    const conditions = describeConditions(code);
    const parts = [`high ${high}°`, `low ${low}°`, conditions];
    if (precipitationChance !== null) parts.push(`${precipitationChance}% chance of ${describePrecipitation(code)}`);
    return { place, high, low, units, conditions, precipitationChance, summary: `${place}: ${parts.join(", ")}` };
  },
});
