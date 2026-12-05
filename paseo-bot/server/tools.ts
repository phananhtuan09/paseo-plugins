import { defineAgentTool, type AgentToolDefinition } from "@getpaseo/plugin/server";
import { z } from "zod";
import { routineInputSchema } from "../shared/contracts";
import {
  deleteRoutine,
  fireRoutine,
  listRoutines,
  listRuns,
  reconcileRuns,
  saveRoutine,
  setPaused,
} from "./routines";
import { getBot } from "./store";

const json = (value: unknown) => ({ text: JSON.stringify(value, null, 2) });

/** Tools that let a bot chat manage its own routines, the same way the Routines tab does. */
export function routineTools(botId: string): AgentToolDefinition[] {
  const activeGuard = () => {
    if (getBot(botId).archivedAt) throw new Error("Bot is archived");
  };
  return [
    defineAgentTool({
      name: "routine_list",
      description: "List this bot's routines with their schedule, paused state and next run time.",
      input: z.object({}),
      execute: () => json(listRoutines(botId)),
    }),
    defineAgentTool({
      name: "routine_save",
      description:
        "Create a routine of this bot, or update one when `id` is given. Each run starts a new chat of this bot with `prompt`. " +
        'Schedule is one of {kind:"cron", expr:"0 21 * * *", timezone:"Asia/Ho_Chi_Minh"}, ' +
        '{kind:"interval", minutes: 5-1440} or {kind:"once", at: ISO date-time}.',
      input: routineInputSchema,
      execute: (routine) => {
        activeGuard();
        return json(saveRoutine(botId, routine));
      },
    }),
    defineAgentTool({
      name: "routine_set_paused",
      description: "Pause or resume a routine of this bot.",
      input: z.object({ id: z.string(), paused: z.boolean() }),
      execute: ({ id, paused }) => json(setPaused(botId, id, paused)),
    }),
    defineAgentTool({
      name: "routine_delete",
      description: "Delete a routine of this bot. Its run history is kept.",
      input: z.object({ id: z.string() }),
      execute: ({ id }) => {
        deleteRoutine(botId, id);
        return { text: "Deleted" };
      },
    }),
    defineAgentTool({
      name: "routine_run_now",
      description:
        "Run a routine of this bot once now. It starts a new chat and returns the run; check it later with routine_runs.",
      input: z.object({ id: z.string() }),
      execute: async ({ id }, { paseo }) => {
        activeGuard();
        return json(await fireRoutine(paseo, botId, id));
      },
    }),
    defineAgentTool({
      name: "routine_runs",
      description:
        "List this bot's recent routine runs, newest first, with status (running, waiting_permission, needs_answer, done, error, skipped, stopped), the chat agentId and an error note.",
      input: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      execute: async ({ limit }, { paseo }) => {
        await reconcileRuns(paseo, botId);
        return json(listRuns(botId).slice(0, limit ?? 10));
      },
    }),
  ];
}
