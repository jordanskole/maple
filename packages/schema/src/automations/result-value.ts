import { z } from "zod";

/**
 * Plain data, as JSON holds it: a step's result, an event's data, or a setting. Something in memory may still have
 * undefined in it (an optional field), which is read as JSON would write it: no field, or null in a list.
 */
export const ResultValueSchema: z.ZodType<z.core.util.JSONType> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(ResultValueSchema.optional().transform((item) => item ?? null)),
    ResultObjectSchema,
  ]),
);
export type ResultValue = z.infer<typeof ResultValueSchema>;

/** An object of them, such as an event's data or an action's params. */
export const ResultObjectSchema = z
  .record(z.string(), ResultValueSchema.optional())
  .transform((object) => Object.fromEntries(Object.entries(object).flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const]))));
export type ResultObject = z.infer<typeof ResultObjectSchema>;
