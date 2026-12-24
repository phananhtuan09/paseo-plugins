import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { priority, statusLabels, type Status } from "./radar";

// Older saved settings may still carry `dismissed` and `reports`; the object schema strips them.
export const preferences = defineSettings({
  id: "radar",
  scope: "device",
  version: 1,
  schema: z.object({
    seen: z
      .record(
        z.string(),
        z.object({
          version: z.string(),
          state: z.enum(priority),
          status: z.enum(Object.keys(statusLabels) as Status[]).optional(),
          at: z.string(),
        }),
      )
      .default({}),
  }),
});
