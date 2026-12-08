import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const avatarSchema = z.object({
  kind: z.enum(["pixel", "url", "upload"]),
  seed: z.number().int(),
  url: z.string().optional(),
});
export type Avatar = z.infer<typeof avatarSchema>;

export const botSchema = z.object({
  id: z.string(),
  name: z.string(),
  soul: z.string(),
  provider: z.string(),
  model: z.string(),
  modeId: z.string().nullable(),
  avatar: avatarSchema,
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  /** Pinned bots get their own row in the sidebar. */
  pinned: z.boolean().optional(),
});
export type Bot = z.infer<typeof botSchema>;

export const botInputSchema = z.object({
  name: z.string(),
  soul: z.string(),
  provider: z.string(),
  model: z.string(),
  modeId: z.string().nullable(),
  avatar: avatarSchema,
});
export type BotInput = z.infer<typeof botInputSchema>;

export const scheduleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cron"), expr: z.string(), timezone: z.string() }),
  z.object({ kind: z.literal("interval"), minutes: z.number().int() }),
  z.object({ kind: z.literal("once"), at: z.string() }),
]);
export type Schedule = z.infer<typeof scheduleSchema>;

export const routineSchema = z.object({
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  schedule: scheduleSchema,
  paused: z.boolean(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
  /** Plain-language schedule, e.g. "Weekdays at 09:00, Asia/Ho_Chi_Minh". */
  summary: z.string(),
});
export type Routine = z.infer<typeof routineSchema>;

export const routineInputSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  prompt: z.string(),
  schedule: scheduleSchema,
});
export type RoutineInput = z.infer<typeof routineInputSchema>;

export const runStatusSchema = z.enum([
  "running",
  "waiting_permission",
  "needs_answer",
  "done",
  "error",
  "stopped",
  "skipped",
]);
export type RunStatus = z.infer<typeof runStatusSchema>;

export const runSchema = z.object({
  id: z.string(),
  routineId: z.string(),
  routineName: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  status: runStatusSchema,
  agentId: z.string().nullable(),
  note: z.string().nullable(),
});
export type Run = z.infer<typeof runSchema>;

export const skillSchema = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
});
export type Skill = z.infer<typeof skillSchema>;

export const availableSkillSchema = z.object({
  name: z.string(),
  description: z.string(),
  source: z.string(),
});
export type AvailableSkill = z.infer<typeof availableSkillSchema>;

export const chatSchema = z.object({
  botId: z.string(),
  agentId: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  status: z.string(),
  waitingPermission: z.boolean(),
  /** The routine run in this chat ended with a question for the user. */
  needsAnswer: z.boolean(),
  updatedAt: z.string(),
  routineRunId: z.string().nullable(),
  /** The task this chat works on, or null for an ordinary chat. */
  taskId: z.string().nullable(),
});
export type Chat = z.infer<typeof chatSchema>;

const botId = z.object({ botId: z.string() });
const ok = z.object({ ok: z.literal(true) });

export const botList = defineRpc({
  name: "bot.list",
  input: z.object({}),
  output: z.object({ bots: z.array(botSchema) }),
});
export const botCreate = defineRpc({ name: "bot.create", input: botInputSchema, output: botSchema });
export const botUpdate = defineRpc({
  name: "bot.update",
  input: botInputSchema.extend({ botId: z.string() }),
  output: botSchema,
});
export const botArchive = defineRpc({ name: "bot.archive", input: botId, output: botSchema });
export const botRestore = defineRpc({ name: "bot.restore", input: botId, output: botSchema });
export const botPin = defineRpc({
  name: "bot.pin",
  input: botId.extend({ pinned: z.boolean() }),
  output: botSchema,
});
export const botDelete = defineRpc({ name: "bot.delete", input: botId, output: ok });

export const protocolGet = defineRpc({
  name: "protocol.get",
  input: z.object({ botId: z.string().optional() }),
  output: z.object({ text: z.string() }),
});

export const avatarSet = defineRpc({
  name: "avatar.set",
  input: botId.extend({ pngBase64: z.string() }),
  output: botSchema,
});
export const avatarGet = defineRpc({
  name: "avatar.get",
  input: botId,
  output: z.object({ dataUri: z.string().nullable() }),
});

export const memoryGet = defineRpc({
  name: "memory.get",
  input: botId,
  output: z.object({
    content: z.string(),
    revision: z.string(),
    lines: z.number(),
    bytes: z.number(),
    overLimit: z.boolean(),
    maxLines: z.number(),
    maxBytes: z.number(),
  }),
});
export const memorySave = defineRpc({
  name: "memory.save",
  input: botId.extend({ content: z.string(), baseRevision: z.string() }),
  output: z.object({ status: z.enum(["saved", "conflict"]), revision: z.string() }),
});

export const skillList = defineRpc({
  name: "skill.list",
  input: botId,
  output: z.object({ skills: z.array(skillSchema) }),
});
export const skillSave = defineRpc({
  name: "skill.save",
  input: botId.extend({ skill: skillSchema, previousName: z.string().nullable() }),
  output: ok,
});
export const skillDelete = defineRpc({
  name: "skill.delete",
  input: botId.extend({ name: z.string() }),
  output: ok,
});
export const skillAvailable = defineRpc({
  name: "skill.available",
  input: z.object({}),
  output: z.object({ skills: z.array(availableSkillSchema) }),
});
export const skillImport = defineRpc({
  name: "skill.import",
  input: botId.extend({ source: z.string(), name: z.string() }),
  output: ok,
});

export const chatList = defineRpc({
  name: "chat.list",
  input: z.object({ botId: z.string().optional() }),
  output: z.object({ chats: z.array(chatSchema) }),
});
export const chatCreate = defineRpc({
  name: "chat.create",
  input: botId,
  output: z.object({ agentId: z.string() }),
});
export const chatArchive = defineRpc({
  name: "chat.archive",
  input: z.object({ agentId: z.string() }),
  output: ok,
});

export const routineList = defineRpc({
  name: "routine.list",
  input: botId,
  output: z.object({ routines: z.array(routineSchema) }),
});
export const routineSave = defineRpc({
  name: "routine.save",
  input: botId.extend({ routine: routineInputSchema }),
  output: routineSchema,
});
/** Validates a schedule and describes it, so the editor can show problems before saving. */
export const schedulePreview = defineRpc({
  name: "schedule.preview",
  input: z.object({ schedule: scheduleSchema }),
  output: z.object({ error: z.string().nullable(), summary: z.string().nullable(), nextRunAt: z.string().nullable() }),
});
export const routineDelete = defineRpc({
  name: "routine.delete",
  input: botId.extend({ routineId: z.string() }),
  output: ok,
});
export const routinePause = defineRpc({
  name: "routine.pause",
  input: botId.extend({ routineId: z.string(), paused: z.boolean() }),
  output: routineSchema,
});
export const routineRunNow = defineRpc({
  name: "routine.run-now",
  input: botId.extend({ routineId: z.string() }),
  output: runSchema,
});
export const routineStopRun = defineRpc({
  name: "routine.stop-run",
  input: botId.extend({ runId: z.string() }),
  output: ok,
});
export const runList = defineRpc({
  name: "run.list",
  input: botId,
  output: z.object({ runs: z.array(runSchema) }),
});

// ---- Chief and tasks

/** The built-in lead bot; its directory id is stable so tools and chats can find it. */
export const CHIEF_ID = "chief";
export const TASK_LABEL = "paseo-bot-task";
/** worker, verify or review: which task chat this agent is. */
export const TASK_ROLE_LABEL = "paseo-bot-task-role";

export const taskStatusSchema = z.enum([
  "queued",
  "working",
  "input-required",
  "blocked",
  "failed",
  "stalled",
  "completed",
  "canceled",
]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskRiskSchema = z.enum(["low", "medium", "high"]);
export type TaskRisk = z.infer<typeof taskRiskSchema>;

export const taskContractSchema = z.object({
  plan: z.string(),
  scope: z.array(z.string()),
  /** One entry per outcome criterion, each with at least one check. */
  criteria: z.array(
    z.object({
      /** 1-based index into the task's criteria; older stored contracts may omit it. */
      number: z.number().int().optional(),
      /** Optional worker text for readability; display uses the task criterion text. */
      criterion: z.string().default(""),
      checks: z.array(z.string()),
    }),
  ),
  riskyActions: z.array(z.string()),
  risk: taskRiskSchema,
  status: z.enum(["pending", "approved", "rejected"]),
  at: z.string(),
});
export type TaskContract = z.infer<typeof taskContractSchema>;

export const taskReportSchema = z.object({
  summary: z.string(),
  criteria: z.array(z.object({ criterion: z.string(), evidence: z.string(), passed: z.boolean() })),
  artifacts: z.array(z.string()),
  notVerified: z.string(),
  question: z.string(),
  /** Set on a bot's first accepted report, so the card it must keep current is named there. */
  serviceCard: z.string().default(""),
  at: z.string(),
});
export type TaskReport = z.infer<typeof taskReportSchema>;

export const taskSignalsSchema = z.object({
  agentOutcome: z.string(),
  failedTools: z.number().int(),
  deniedPermissions: z.number().int(),
  timedOut: z.boolean(),
  outOfScopeFiles: z.array(z.string()),
  missingArtifacts: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type TaskSignals = z.infer<typeof taskSignalsSchema>;

export const taskVerificationSchema = z.object({
  tier: taskRiskSchema,
  state: z.enum(["none", "running", "passed", "failed"]),
  note: z.string(),
  evidence: z.array(z.string()),
});
export type TaskVerification = z.infer<typeof taskVerificationSchema>;

export const taskHistorySchema = z.object({
  at: z.string(),
  from: taskStatusSchema.nullable(),
  to: taskStatusSchema,
  note: z.string(),
});

export const taskSchema = z.object({
  id: z.string(),
  /** The Chief chat that assigned the task and receives its events. */
  chiefAgentId: z.string(),
  botId: z.string(),
  botName: z.string(),
  objective: z.string(),
  why: z.string(),
  inputs: z.array(z.string()),
  criteria: z.array(z.string()),
  risk: taskRiskSchema,
  dependsOn: z.array(z.string()),
  status: taskStatusSchema,
  contract: taskContractSchema.nullable(),
  report: taskReportSchema.nullable(),
  signals: taskSignalsSchema.nullable(),
  verification: taskVerificationSchema,
  workerAgentId: z.string().nullable(),
  /** Verifier and reviewer chats, also task chats of the same bot. */
  verifyAgentId: z.string().nullable(),
  reviewAgentId: z.string().nullable(),
  /** Verify and review chats from before a reopen; archived when the task is deleted. */
  pastChatIds: z.array(z.string()).optional(),
  reworkCount: z.number().int(),
  needsUser: z.boolean(),
  question: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  history: z.array(taskHistorySchema),
  /** Set when the owner deleted the task; it stays in the ledger file but is hidden everywhere. */
  archivedAt: z.string().nullable().optional(),
});
export type Task = z.infer<typeof taskSchema>;

export const chiefChatSchema = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  total: z.number().int(),
  active: z.number().int(),
  needsAnswer: z.number().int(),
});
export type ChiefChat = z.infer<typeof chiefChatSchema>;

export const taskOverview = defineRpc({
  name: "task.overview",
  input: z.object({}),
  output: z.object({ tasks: z.array(taskSchema), chats: z.array(chiefChatSchema) }),
});

export const taskArchive = defineRpc({
  name: "task.archive",
  input: z.object({ taskId: z.string() }),
  output: z.object({ taskId: z.string(), archivedChats: z.number().int(), failedChats: z.array(z.string()) }),
});

export const chiefRestore = defineRpc({
  name: "chief.restore",
  input: z.object({}),
  output: botSchema,
});

export const serviceCardGet = defineRpc({
  name: "service-card.get",
  input: botId,
  output: z.object({ content: z.string(), revision: z.string(), exists: z.boolean() }),
});
export const serviceCardSave = defineRpc({
  name: "service-card.save",
  input: botId.extend({ content: z.string(), baseRevision: z.string() }),
  output: z.object({ status: z.enum(["saved", "conflict"]), revision: z.string() }),
});

export const MEMORY_MAX_LINES = 200;
export const MEMORY_MAX_BYTES = 24 * 1024;
export const BOT_LABEL = "paseo-bot";
export const RUN_LABEL = "paseo-bot-run";
export const NEEDS_ANSWER_MARKER = "NEEDS_ANSWER";
