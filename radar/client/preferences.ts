import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import {
  MAX_REPORT_FIELD,
  priority,
  statusLabels,
  type Status,
} from "./radar";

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
      requestedAt: z.string().default(""),
      status: z.enum(["initializing", "running", "idle", "error", "closed"]).default("idle"),
      report: z.object({
        decisionNeeded: z.string().max(MAX_REPORT_FIELD).optional(),
        hasBlockers: z.boolean(), hasRemaining: z.boolean(),
        requests: z.string().max(MAX_REPORT_FIELD), changes: z.string().max(MAX_REPORT_FIELD), progress: z.string().max(MAX_REPORT_FIELD), remaining: z.string().max(MAX_REPORT_FIELD),
        decisions: z.string().max(MAX_REPORT_FIELD), blockers: z.string().max(MAX_REPORT_FIELD), recentChanges: z.string().max(MAX_REPORT_FIELD), nextStep: z.string().max(MAX_REPORT_FIELD),
      }).optional(),
      activitySeq: z.number().default(0),
      receivedAt: z.string().default(""),
      pending: z.boolean().default(false),
      failed: z.boolean().default(false),
    })).default({}),
  }),
});
