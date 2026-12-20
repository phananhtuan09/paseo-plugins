import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { priority, statusLabels, type Status } from "./radar";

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
    dismissed: z.record(z.string(), z.string()).default({}),
    reports: z.record(z.string(), z.object({
      id: z.string(),
      prompt: z.string().default(""),
      epoch: z.string().default(""),
      status: z.enum(["initializing", "running", "idle", "error", "closed"]).default("idle"),
      report: z.object({
        decisionNeeded: z.string().optional(),
        hasBlockers: z.boolean(), hasRemaining: z.boolean(),
        requests: z.string(), changes: z.string(), progress: z.string(), remaining: z.string(),
        decisions: z.string(), blockers: z.string(), recentChanges: z.string(), nextStep: z.string(),
      }).optional(),
      activitySeq: z.number().default(0),
      receivedAt: z.string().default(""),
      pending: z.boolean().default(false),
      failed: z.boolean().default(false),
    })).default({}),
  }),
});
