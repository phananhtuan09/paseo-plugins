import { defineAgentTool, type AgentToolDefinition, type AgentToolResult } from "@getpaseo/plugin/server";
import { z } from "zod";
import { routineInputSchema, skillSchema } from "../shared/contracts";
import {
  deleteRoutine,
  fireRoutine,
  listRoutines,
  listRuns,
  reconcileRuns,
  saveRoutine,
  setPaused,
  waitForRun,
} from "./routines";
import { UsageError } from "./errors";
import { appendBugReport, BUG_REPORTS, errorMessage, logError, logEvent } from "./log";
import { deleteSkill, getBot, listSkills, saveSkill } from "./store";

export const json = (value: unknown) => ({ text: JSON.stringify(value, null, 2) });

/**
 * Runs a tool body and audits it. A UsageError goes back to the bot to fix its call; any other
 * error is a plugin bug, logged with its stack under an id the bot can report.
 */
export async function audited(
  botId: string,
  agentId: string,
  tool: string,
  body: () => AgentToolResult | Promise<AgentToolResult>,
): Promise<AgentToolResult> {
  const entry = { event: "tool.call", botId, agentId, tool };
  try {
    const result = await body();
    logEvent({ ...entry, ok: !result.isError });
    return result;
  } catch (error) {
    if (error instanceof UsageError) {
      logEvent({ ...entry, ok: false, usageError: error.message });
      return { text: error.message, isError: true };
    }
    const errorId = logError(entry, error);
    return {
      text:
        `paseo-bot plugin error ${errorId}: ${errorMessage(error)}\n` +
        "This is a bug in the paseo-bot plugin, not a mistake in your call. Do not work around it by editing plugin files; " +
        `call report_plugin_bug with errorId "${errorId}" and mention it in your report.`,
      isError: true,
    };
  }
}

/** Tools that let a bot chat manage its own skills, the same way the Skills tab does. */
export function skillTools(botId: string): AgentToolDefinition[] {
  return [
    defineAgentTool({
      name: "skill_list",
      description: "List this bot's own skills by name and description.",
      input: z.object({}),
      execute: (_input, { agent }) => audited(botId, agent.id, "skill_list", async () => json(listSkills(botId).map(({ name, description }) => ({ name, description })))),
    }),
    defineAgentTool({
      name: "skill_get",
      description: "Read one of this bot's own skills, including its full body.",
      input: z.object({ name: z.string() }),
      execute: ({ name }, { agent }) =>
        audited(botId, agent.id, "skill_get", async () => {
          const skill = listSkills(botId).find((s) => s.name === name);
          if (!skill) return { text: `Skill not found: ${name}`, isError: true };
          return json(skill);
        }),
    }),
    defineAgentTool({
      name: "skill_save",
      description:
        "Create or update one of this bot's own skills. `name` is lowercase letters, digits and hyphens; `body` is the Markdown after the frontmatter. " +
        "Give `previousName` to rename a skill. Always change skills with this tool, never by editing the copies in the working directory, which are overwritten.",
      input: skillSchema.extend({ previousName: z.string().optional() }),
      execute: ({ previousName, ...skill }, { agent }) =>
        audited(botId, agent.id, "skill_save", async () => {
          saveSkill(botId, skill, previousName ?? null);
          return { text: `Saved skill ${skill.name}; new chats load it.` };
        }),
    }),
    defineAgentTool({
      name: "skill_delete",
      description: "Delete one of this bot's own skills.",
      input: z.object({ name: z.string() }),
      execute: ({ name }, { agent }) =>
        audited(botId, agent.id, "skill_delete", async () => {
          deleteSkill(botId, name);
          return { text: `Deleted skill ${name}` };
        }),
    }),
  ];
}

/** Tools that let a bot chat manage its own routines, the same way the Routines tab does. */
export function routineTools(botId: string): AgentToolDefinition[] {
  const activeGuard = () => {
    if (getBot(botId).archivedAt) throw new UsageError("Bot is archived");
  };
  return [
    defineAgentTool({
      name: "routine_list",
      description: "List this bot's routines with their schedule, paused state and next run time.",
      input: z.object({}),
      execute: (_input, { agent }) => audited(botId, agent.id, "routine_list", async () => json(listRoutines(botId))),
    }),
    defineAgentTool({
      name: "routine_save",
      description:
        "Create a routine of this bot, or update one when `id` is given. Each run starts a new chat of this bot with `prompt`. " +
        'Schedule is one of {kind:"cron", expr:"0 21 * * *", timezone:"Asia/Ho_Chi_Minh"}, ' +
        '{kind:"interval", minutes: 1-1440} or {kind:"once", at: ISO date-time}.',
      input: routineInputSchema,
      execute: (routine, { agent }) =>
        audited(botId, agent.id, "routine_save", async () => {
          activeGuard();
          return json(saveRoutine(botId, routine));
        }),
    }),
    defineAgentTool({
      name: "routine_set_paused",
      description: "Pause or resume a routine of this bot.",
      input: z.object({ id: z.string(), paused: z.boolean() }),
      execute: ({ id, paused }, { agent }) => audited(botId, agent.id, "routine_set_paused", async () => json(setPaused(botId, id, paused))),
    }),
    defineAgentTool({
      name: "routine_delete",
      description: "Delete a routine of this bot. Its run history is kept.",
      input: z.object({ id: z.string() }),
      execute: ({ id }, { agent }) =>
        audited(botId, agent.id, "routine_delete", async () => {
          deleteRoutine(botId, id);
          return { text: "Deleted" };
        }),
    }),
    defineAgentTool({
      name: "routine_run_now",
      description:
        "Run a routine of this bot once now. It starts a new chat and returns the run; wait for it with routine_wait.",
      input: z.object({ id: z.string() }),
      execute: ({ id }, { agent, paseo }) =>
        audited(botId, agent.id, "routine_run_now", async () => {
          activeGuard();
          return json(await fireRoutine(paseo, botId, id));
        }),
    }),
    defineAgentTool({
      name: "routine_wait",
      description:
        "Wait for one of this bot's routine runs to finish, then return the run and the last message of its chat. " +
        "Use it after routine_run_now instead of sleeping or polling. Waits up to timeoutSeconds (default 120, max 300); " +
        "if `finished` is false the run is still going, so call routine_wait again.",
      input: z.object({
        runId: z.string().describe("The run id returned by routine_run_now or routine_runs"),
        timeoutSeconds: z.number().int().min(5).max(300).optional(),
      }),
      execute: ({ runId, timeoutSeconds }, { agent, paseo }) =>
        audited(botId, agent.id, "routine_wait", async () => json(await waitForRun(paseo, botId, runId, (timeoutSeconds ?? 120) * 1000))),
    }),
    defineAgentTool({
      name: "routine_runs",
      description:
        "List this bot's recent routine runs, newest first, with status (running, waiting_permission, needs_answer, done, error, skipped, stopped), the chat agentId and an error note.",
      input: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      execute: ({ limit }, { agent, paseo }) =>
        audited(botId, agent.id, "routine_runs", async () => {
          await reconcileRuns(paseo, botId);
          return json(listRuns(botId).slice(0, limit ?? 10));
        }),
    }),
  ];
}

/** Lets a bot file a bug against the plugin itself, for the owner to fix later. */
export function bugReportTool(botId: string): AgentToolDefinition {
  return defineAgentTool({
    name: "report_plugin_bug",
    description:
      "Report a bug in the paseo-bot plugin (its routine_*, skill_* tools, routines, memory loading or settings), for the owner to fix later. " +
      "Use it when a tool returns a 'paseo-bot plugin error', or the plugin clearly behaves differently from what its tools or the Routines/Skills tabs promise. " +
      "Do not use it for your own mistakes or for errors in the user's task.",
    input: z.object({
      title: z.string().min(1).describe("One-line summary"),
      doing: z.string().min(1).describe("What you were doing for the user"),
      steps: z.string().min(1).describe("Exact tool calls or actions that led to the problem"),
      expected: z.string().min(1),
      actual: z.string().min(1).describe("What happened, with the exact error text"),
      errorId: z.string().optional().describe("The err_... id from a plugin error, if any"),
    }),
    execute: (report, { agent }) =>
      audited(botId, agent.id, "report_plugin_bug", async () => {
        const id = appendBugReport(report, { botId, botName: getBot(botId).name, agentId: agent.id });
        return { text: `Reported as ${id} in ${BUG_REPORTS}. Tell the user this id in your report.` };
      }),
  });
}
