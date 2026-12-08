import type { AgentToolDefinition, AgentToolResult } from "@getpaseo/plugin/server";
import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { CHIEF_ID, taskRiskSchema } from "../shared/contracts";
import { audited, json } from "./tools";
import { UsageError } from "./errors";
import { logEvent } from "./log";
import {
  answerWorker,
  archiveTask,
  askUser,
  assignTask,
  cancelTask,
  chiefBotRows,
  decideContract,
  getTask,
  readTasks,
  recordContract,
  recordReport,
  recordReview,
  recordVerification,
  reopenTask,
  type ReportInput,
} from "./tasks";
import {
  deleteRoutine,
  listRoutines,
  listRuns,
  reconcileRuns,
  saveRoutine,
  setPaused,
} from "./routines";
import {
  deleteSkill,
  getBot,
  listBots,
  listSkills,
  readMemory,
  readServiceCard,
  saveBot,
  saveMemory,
  saveSkill,
} from "./store";
import { routineInputSchema, skillSchema } from "../shared/contracts";
import { visibleTasks } from "./task-logic";

const botRef = z.string().describe("Bot id or exact bot name");
const taskId = z.string().describe("Task id such as T-41");

/** Chief's coordination and bot-management tools. */
export function chiefTools(agentId: string, notify: Parameters<typeof askUser>[2]): AgentToolDefinition[] {
  const resolveBot = (ref: string) => {
    const bots = listBots().filter((bot) => !bot.archivedAt && bot.id !== CHIEF_ID);
    const bot = bots.find((entry) => entry.id === ref) ?? bots.find((entry) => entry.name.toLowerCase() === ref.toLowerCase());
    if (!bot) throw new UsageError(`Bot not found: ${ref}`);
    return bot;
  };
  const auditChange = (target: string, change: string, extra: Record<string, unknown> = {}) =>
    logEvent({ event: "chief.bot-change", botId: target, ok: true, actorAgentId: agentId, change, ...extra });

  return [
    defineAgentTool({
      name: "task_assign",
      description:
        "Assign one task to one bot. Give the outcome (objective), why it matters, done criteria from the owner's view, risk, inputs as references, and optional task ids this task waits for. Only Chief assigns tasks.",
      input: z.object({
        bot: botRef,
        objective: z.string().min(1),
        why: z.string().min(1),
        doneCriteria: z.array(z.string().min(1)).min(1),
        risk: taskRiskSchema,
        inputs: z.array(z.string()).optional(),
        dependsOn: z.array(z.string()).optional(),
      }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_assign", async () => {
          const bot = resolveBot(input.bot);
          const task = await assignTask(paseo, {
            chiefAgentId: agent.id,
            botId: bot.id,
            objective: input.objective,
            why: input.why,
            criteria: input.doneCriteria,
            risk: input.risk,
            inputs: input.inputs,
            dependsOn: input.dependsOn,
          });
          return json({
            taskId: task.id,
            status: task.status,
            bot: task.botName,
            message:
              task.status === "queued"
                ? `${task.id} is queued${task.dependsOn.length ? ` until ${task.dependsOn.join(", ")} completes` : ` behind ${task.botName}'s current task`}.`
                : `${task.id} started in a new ${task.botName} chat.`,
          });
        }),
    }),
    defineAgentTool({
      name: "task_list",
      description: "Read this Chief chat's task ledger: status, bot, objective, risk, contract, report, verification, rework and history summary.",
      input: z.object({}),
      execute: (_input, { agent }) =>
        audited(CHIEF_ID, agent.id, "task_list", async () =>
          json(
            visibleTasks(readTasks())
              .filter((task) => task.chiefAgentId === agent.id)
              .map((task) => ({
                id: task.id,
                bot: task.botName,
                status: task.status,
                objective: task.objective,
                risk: task.risk,
                dependsOn: task.dependsOn,
                contract: task.contract ? { status: task.contract.status, plan: task.contract.plan } : null,
                report: task.report,
                signals: task.signals,
                verification: task.verification,
                reworkCount: task.reworkCount,
                needsUser: task.needsUser,
                question: task.question,
                note: task.note,
                history: task.history.slice(-8),
                updatedAt: task.updatedAt,
              })),
          ),
        ),
    }),
    defineAgentTool({
      name: "task_answer",
      description: "Answer a worker's question in that task's running chat and move the task back to working.",
      input: z.object({ taskId, answer: z.string().min(1) }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_answer", async () => {
          const task = await answerWorker(paseo, input.taskId, input.answer);
          return json({ taskId: task.id, status: task.status, message: "Sent to the worker chat." });
        }),
    }),
    defineAgentTool({
      name: "task_ask_user",
      description:
        "Ask the owner a question you cannot decide. Paseo sends a needs-answer notification that opens this Chief chat. Also write the question in your reply.",
      input: z.object({
        taskId,
        question: z.string().min(1),
        options: z.array(z.string()).optional(),
        recommendation: z.string().optional(),
      }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "task_ask_user", async () => {
          const body = [
            input.question,
            ...(input.options ?? []).map((option, index) => `${String.fromCharCode(97 + index)}) ${option}`),
            input.recommendation ? `Recommendation: ${input.recommendation}` : "",
          ]
            .filter(Boolean)
            .join("\n");
          const task = await askUser(input.taskId, body, notify);
          return json({ taskId: task.id, needsUser: true, message: "The owner was notified. Write the question and options in your reply." });
        }),
    }),
    defineAgentTool({
      name: "task_decide_contract",
      description: "Approve or reject a contract that the plugin did not auto-approve, and send the decision to the worker chat.",
      input: z.object({ taskId, decision: z.enum(["approve", "reject"]), note: z.string().optional() }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_decide_contract", async () => {
          const task = await decideContract(paseo, input.taskId, input.decision, input.note ?? "");
          return json({ taskId: task.id, status: task.status, message: "The worker was told to continue or revise." });
        }),
    }),
    defineAgentTool({
      name: "task_reopen",
      description: "Send a failed, blocked, stalled or wrong task back with concrete evidence. At most twice per task.",
      input: z.object({ taskId, evidence: z.string().min(1) }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_reopen", async () => {
          const task = await reopenTask(paseo, input.taskId, input.evidence);
          return json({ taskId: task.id, status: task.status, reworkCount: task.reworkCount });
        }),
    }),
    defineAgentTool({
      name: "task_cancel",
      description:
        "Cancel an unfinished task and stop its chats, when the owner asks. waitingOnThis lists queued tasks that depend on it and will never start; cancel or reassign them.",
      input: z.object({ taskId }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_cancel", async () => {
          const task = await cancelTask(paseo, input.taskId);
          const waitingOnThis = readTasks()
            .filter((entry) => entry.status === "queued" && entry.dependsOn.includes(task.id))
            .map((entry) => entry.id);
          return json({ ...task, waitingOnThis });
        }),
    }),
    defineAgentTool({
      name: "task_archive",
      description:
        "Delete a completed or canceled task when the owner asks: it disappears from task_list and the Tasks panel (the ledger file keeps it), and the worker, verify and review chats of the task are archived. Cancel an active task first with task_cancel.",
      input: z.object({ taskId }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "task_archive", async () => json(await archiveTask(paseo, input.taskId))),
    }),
    defineAgentTool({
      name: "bot_list",
      description: "List the other bots with their service card, busy state and current task. Pick a bot from this, not from SOULs.",
      input: z.object({}),
      execute: (_input, { agent }) => audited(CHIEF_ID, agent.id, "bot_list", async () => json(chiefBotRows())),
    }),
    defineAgentTool({
      name: "bot_get",
      description: "Read one bot's Soul, memory, service card, provider and model. You cannot change its model or approval mode.",
      input: z.object({ bot: botRef }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_get", async () => {
          const bot = resolveBot(input.bot);
          return json({
            id: bot.id,
            name: bot.name,
            provider: bot.provider,
            model: bot.model,
            soul: bot.soul,
            memory: readMemory(bot.id).content.slice(0, 8000),
            serviceCard: readServiceCard(bot.id),
          });
        }),
    }),
    defineAgentTool({
      name: "bot_set_soul",
      description: "Replace another bot's Soul. Tell the owner exactly what changed.",
      input: z.object({ bot: botRef, soul: z.string().min(1) }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_set_soul", async () => {
          const bot = resolveBot(input.bot);
          saveBot({ ...bot, soul: input.soul });
          auditChange(bot.id, "soul");
          return json({ bot: bot.name, message: "Soul saved. New chats load it; tell the owner what changed." });
        }),
    }),
    defineAgentTool({
      name: "bot_set_memory",
      description: "Replace another bot's MEMORY.md. Read it with bot_get first so you keep what is still true.",
      input: z.object({ bot: botRef, content: z.string() }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_set_memory", async () => {
          const bot = resolveBot(input.bot);
          const current = readMemory(bot.id);
          saveMemory(bot.id, input.content, current.revision);
          auditChange(bot.id, "memory");
          return json({ bot: bot.name, message: "Memory saved." });
        }),
    }),
    defineAgentTool({
      name: "bot_skill_list",
      description: "List another bot's skills.",
      input: z.object({ bot: botRef }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_skill_list", async () => json(listSkills(resolveBot(input.bot).id))),
    }),
    defineAgentTool({
      name: "bot_skill_save",
      description: "Create or update another bot's skill.",
      input: z.object({ bot: botRef, skill: skillSchema, previousName: z.string().optional() }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_skill_save", async () => {
          const bot = resolveBot(input.bot);
          saveSkill(bot.id, input.skill, input.previousName ?? null);
          auditChange(bot.id, "skill", { name: input.skill.name });
          return json({ bot: bot.name, message: `Saved skill ${input.skill.name}.` });
        }),
    }),
    defineAgentTool({
      name: "bot_skill_delete",
      description: "Delete another bot's skill.",
      input: z.object({ bot: botRef, name: z.string() }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_skill_delete", async () => {
          const bot = resolveBot(input.bot);
          deleteSkill(bot.id, input.name);
          auditChange(bot.id, "skill-delete", { name: input.name });
          return json({ bot: bot.name, message: `Deleted skill ${input.name}.` });
        }),
    }),
    defineAgentTool({
      name: "bot_routine_list",
      description: "List another bot's routines.",
      input: z.object({ bot: botRef }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_routine_list", async () => json(listRoutines(resolveBot(input.bot).id))),
    }),
    defineAgentTool({
      name: "bot_routine_runs",
      description:
        "List another bot's recent routine runs, newest first, with status, the run chat's agentId (open it in Paseo to see the session) and an error note.",
      input: z.object({ bot: botRef, limit: z.number().int().min(1).max(50).optional() }),
      execute: (input, { agent, paseo }) =>
        audited(CHIEF_ID, agent.id, "bot_routine_runs", async () => {
          const bot = resolveBot(input.bot);
          await reconcileRuns(paseo, bot.id);
          return json(listRuns(bot.id).slice(0, input.limit ?? 10));
        }),
    }),
    defineAgentTool({
      name: "bot_routine_save",
      description: "Create or update another bot's routine.",
      input: z.object({ bot: botRef, routine: routineInputSchema }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_routine_save", async () => {
          const bot = resolveBot(input.bot);
          const saved = saveRoutine(bot.id, input.routine);
          auditChange(bot.id, "routine", { routineId: saved.id });
          return json(saved);
        }),
    }),
    defineAgentTool({
      name: "bot_routine_pause",
      description: "Pause or resume another bot's routine.",
      input: z.object({ bot: botRef, id: z.string(), paused: z.boolean() }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_routine_pause", async () => {
          const bot = resolveBot(input.bot);
          const saved = setPaused(bot.id, input.id, input.paused);
          auditChange(bot.id, "routine-pause", { routineId: input.id, paused: input.paused });
          return json(saved);
        }),
    }),
    defineAgentTool({
      name: "bot_routine_delete",
      description: "Delete another bot's routine.",
      input: z.object({ bot: botRef, id: z.string() }),
      execute: (input, { agent }) =>
        audited(CHIEF_ID, agent.id, "bot_routine_delete", async () => {
          const bot = resolveBot(input.bot);
          deleteRoutine(bot.id, input.id);
          auditChange(bot.id, "routine-delete", { routineId: input.id });
          return json({ bot: bot.name, message: "Routine deleted." });
        }),
    }),
  ];
}

/** Tools available only in a task's worker chat. */
export function workerTaskTools(taskId: string): AgentToolDefinition[] {
  const botId = () => getTask(taskId).botId;
  return [
    defineAgentTool({
      name: "task_contract",
      description:
        "Declare the plan, scope, risk and at least one check for every numbered done criterion before working. " +
        "Pass the 1-based criterion numbers from the brief; the optional criterion text is for readability only. " +
        "The plugin auto-approves when every criterion number has a check and there is no risky action; otherwise it asks Chief.",
      input: z.object({
        plan: z.string().min(1),
        scope: z.array(z.string()),
        criteria: z
          .array(
            z.object({
              number: z.number().int().min(1).describe("1-based criterion number from the brief"),
              criterion: z.string().optional().describe("Optional criterion text for readability; approval uses the number"),
              checks: z.array(z.string()),
            }),
          )
          .min(1),
        riskyActions: z.array(z.string()).optional(),
        risk: taskRiskSchema,
      }),
      execute: (input, { agent, paseo }) =>
        audited(botId(), agent.id, "task_contract", async () => {
          const result = await recordContract(paseo, agent.id, input);
          return json({ taskId: result.task.id, approved: result.approved, status: result.task.status, message: result.message });
        }),
    }),
    defineAgentTool({
      name: "task_report",
      description:
        "Report the task result once: status, short summary, evidence for every criterion, artifact paths, Not verified / risks, and the question when you need a decision. Then end your turn. " +
        "Rejected until memory/service-card.md is non-empty; write your service card first on your first task.",
      input: z.object({
        status: z.enum(["completed", "input-required", "blocked", "failed"]),
        summary: z.string().min(1),
        criteria: z.array(z.object({ criterion: z.string(), evidence: z.string(), passed: z.boolean().optional() })).optional(),
        artifacts: z.array(z.string()).optional(),
        notVerified: z.string().optional(),
        question: z.string().optional(),
      }),
      execute: (input, { agent, paseo }) =>
        audited(botId(), agent.id, "task_report", async () => {
          const report: ReportInput = {
            status: input.status,
            summary: input.summary,
            criteria: input.criteria,
            artifacts: input.artifacts,
            notVerified: input.notVerified,
            question: input.question,
          };
          const task = await recordReport(paseo, agent.id, report);
          return json({
            taskId: task.id,
            status: task.status,
            message:
              input.status === "completed"
                ? "Report recorded. The plugin verifies it now; end your turn."
                : "Report recorded and Chief was told; end your turn.",
          });
        }),
    }),
  ];
}

/** Runs the contract checks again in a fresh chat of the same bot. */
export function verifierTaskTools(taskId: string): AgentToolDefinition[] {
  const botId = () => getTask(taskId).botId;
  return [
    defineAgentTool({
      name: "task_verify",
      description: "Report whether the contract checks passed in this fresh chat, with the commands and their real output.",
      input: z.object({ pass: z.boolean(), evidence: z.array(z.string()).min(1) }),
      execute: (input, { agent, paseo }) =>
        audited(botId(), agent.id, "task_verify", async () => {
          const task = await recordVerification(paseo, agent.id, input);
          return json({ taskId: task.id, status: task.status, verification: task.verification });
        }),
    }),
  ];
}

/** Fresh-context review of the contract and the result. */
export function reviewerTaskTools(taskId: string): AgentToolDefinition[] {
  const botId = () => getTask(taskId).botId;
  return [
    defineAgentTool({
      name: "task_review",
      description: "Report the review verdict: pass, the risks you found, and one line of reasoning.",
      input: z.object({ pass: z.boolean(), risks: z.array(z.string()), note: z.string().min(1) }),
      execute: (input, { agent, paseo }) =>
        audited(botId(), agent.id, "task_review", async () => {
          const task = await recordReview(paseo, agent.id, input);
          return json({ taskId: task.id, status: task.status, verification: task.verification });
        }),
    }),
  ];
}

/** A tool result helper for places that only need to say something. */
export const text = (value: string): AgentToolResult => ({ text: value });
