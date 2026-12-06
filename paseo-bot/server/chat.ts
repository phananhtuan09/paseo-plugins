import type { PaseoApi } from "@getpaseo/client";
import { execCommand } from "@getpaseo/plugin/server";
import { BOT_LABEL, RUN_LABEL, TASK_LABEL, TASK_ROLE_LABEL, type Chat } from "../shared/contracts";
import { UsageError } from "./errors";
import { errorMessage, logEvent } from "./log";
import {
  REMINDERS,
  WORK_PROTOCOL,
  chiefProtocol,
  memoryInstructions,
  memoryOverLimitNotice,
  routineInstructions,
  taskInstructions,
  truncateMemory,
} from "./protocol";
import {
  getBot,
  hasNativeSkills,
  listSkills,
  readMemory,
  readRuns,
  saveBot,
  skillDirFor,
  syncSkills,
  workDir,
  type StoredBot,
} from "./store";
import { isChief } from "./chief";

function agentProvider(bot: StoredBot): string {
  return bot.model ? `${bot.provider}/${bot.model}` : bot.provider;
}

/** Returns why the bot's provider cannot start a chat, or null when it can. */
export async function providerIssue(paseo: PaseoApi, bot: StoredBot): Promise<string | null> {
  const snapshot = await paseo.providers.snapshot();
  const entry = snapshot.entries.find((e) => e.provider === bot.provider);
  if (!entry) return `Provider "${bot.provider}" no longer exists`;
  if (!entry.enabled) return `Provider "${bot.provider}" is disabled`;
  if (entry.status !== "ready") return `Provider "${bot.provider}" is ${entry.status}`;
  return null;
}

export function buildSystemPrompt(
  bot: StoredBot,
  options: { routine: boolean; task?: { id: string; role: "worker" | "verify" | "review" } },
): string {
  const memoryFile = readMemory(bot.id);
  const memory = truncateMemory(memoryFile.content).trim();
  const skills = listSkills(bot.id);
  const protocol = isChief(bot.id) ? chiefProtocol() : WORK_PROTOCOL;
  const parts = [
    `# Work protocol\n${protocol}`,
    `# Soul\nYour name is ${bot.name}.\n${bot.soul.trim() || "(no special role set)"}`,
    `# Memory file\n${memoryInstructions()}\n\nCurrent contents of MEMORY.md:\n\n${memory || "(empty)"}`,
  ];
  if (memoryFile.overLimit) parts.push(memoryOverLimitNotice(memoryFile.lines, memoryFile.bytes));
  if (skills.length > 0) {
    const dir = skillDirFor(bot.provider);
    if (hasNativeSkills(bot.provider)) {
      parts.push(
        `# Skills\nYour own skills are installed in ./${dir}/ and load when relevant: ${skills.map((s) => s.name).join(", ")}.`,
      );
    } else {
      const lines = skills.map(
        (s) => `- ${s.name}: ${s.description} (read ./${dir}/${s.name}/SKILL.md)`,
      );
      parts.push(`# Skills\nRead a skill file when its description matches the task.\n${lines.join("\n")}`);
    }
  }
  if (options.routine) parts.push(routineInstructions());
  if (options.task) parts.push(taskInstructions(options.task.id, options.task.role));
  parts.push(REMINDERS);
  return parts.join("\n\n");
}

async function ensureWorkspace(paseo: PaseoApi, bot: StoredBot): Promise<string> {
  if (bot.workspaceId) {
    try {
      const workspace = paseo.workspaces.ref(bot.workspaceId);
      const refreshed = await workspace.refresh();
      if (refreshed) return bot.workspaceId;
    } catch (error) {
      // Fall through and create a fresh hidden workspace.
      logEvent({ event: "workspace.refresh", botId: bot.id, ok: false, workspaceId: bot.workspaceId, error: errorMessage(error) });
    }
  }
  const workspace = await paseo.workspaces.create({
    source: { kind: "directory", path: workDir(bot.id) },
    title: `Bot: ${bot.name}`,
    background: true,
  });
  saveBot({ ...bot, workspaceId: workspace.id });
  return workspace.id;
}

// ---- CLI fallback
// Plugin code only gets a daemon handle inside RPC handlers and hooks. Until one arrives (for
// example right after `paseo plugin reload` with no app open), routines start through the
// `paseo` CLI, and the `agent.create.before` hook adds the bot's system prompt.

const cli = () => process.env.PASEO_CLI ?? "paseo";

export async function paseoCli(args: string[]): Promise<unknown> {
  try {
    const { stdout } = await execCommand(cli(), [...args, "--json"], { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr || (error instanceof Error ? error.message : String(error)));
  }
}

function pickId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["agentId", "workspaceId", "id"]) {
    if (typeof record[key] === "string") return record[key] as string;
  }
  for (const key of ["agent", "workspace"]) {
    const nested = pickId(record[key]);
    if (nested) return nested;
  }
  return null;
}

/** Without a daemon handle, asks the CLI whether an agent is still working or waiting. */
export async function agentBusyViaCli(agentId: string): Promise<boolean> {
  try {
    const info = (await paseoCli(["inspect", agentId])) as Record<string, unknown>;
    if (info.Archived) return false;
    const pending = Array.isArray(info.PendingPermissions) ? info.PendingPermissions.length : 0;
    return pending > 0 || info.Status === "running" || info.Status === "initializing";
  } catch (error) {
    logEvent({ event: "cli.inspect", ok: false, agentId, error: errorMessage(error) });
    return false;
  }
}

/** Bots whose next agent, created by the CLI, is a routine run. */
const pendingCliRoutine = new Set<string>();

/** System prompt for an agent created outside the SDK in a bot's working directory. */
export function systemPromptForCliAgent(botId: string): string {
  const routine = pendingCliRoutine.delete(botId);
  return buildSystemPrompt(getBot(botId), { routine });
}

async function createChatWithCli(
  bot: StoredBot,
  options: {
    prompt: string;
    title?: string;
    routineRunId?: string;
    task?: { id: string; role: "worker" | "verify" | "review" };
  },
): Promise<string> {
  console.log(`[paseo-bot] no daemon handle yet; starting "${options.title ?? bot.name}" through the paseo CLI`);
  logEvent({ event: "chat.create.cli", botId: bot.id, routineRunId: options.routineRunId ?? null });
  let workspaceId = bot.workspaceId;
  if (!workspaceId) {
    const created = await paseoCli(["workspace", "create", "--isolation", "local", "--background", "--path", workDir(bot.id), "--title", `Bot: ${bot.name}`]);
    workspaceId = pickId(created);
    if (!workspaceId) throw new Error("paseo workspace create returned no id");
    saveBot({ ...getBot(bot.id), workspaceId });
  }
  const title = (options.title ?? bot.name).slice(0, 200);
  const args = ["run", "--no-wait", "--workspace", workspaceId, "--provider", agentProvider(bot), "--title", title, "--label", `${BOT_LABEL}=${bot.id}`];
  if (bot.modeId) args.push("--mode", bot.modeId);
  if (options.routineRunId) args.push("--label", `${RUN_LABEL}=${options.routineRunId}`);
  if (options.task) args.push("--label", `${TASK_LABEL}=${options.task.id}`, "--label", `${TASK_ROLE_LABEL}=${options.task.role}`);
  args.push("--", options.prompt);
  if (options.routineRunId) pendingCliRoutine.add(bot.id);
  try {
    const agentId = pickId(await paseoCli(args));
    if (!agentId) throw new Error("paseo run returned no agent id");
    logEvent({ event: "chat.create", botId: bot.id, ok: true, agentId, via: "cli", routineRunId: options.routineRunId ?? null });
    return agentId;
  } finally {
    pendingCliRoutine.delete(bot.id);
  }
}

export async function createChat(
  paseo: PaseoApi | null,
  botId: string,
  options: {
    prompt?: string;
    title?: string;
    routineRunId?: string;
    task?: { id: string; role: "worker" | "verify" | "review" };
  } = {},
): Promise<string> {
  const bot = getBot(botId);
  if (bot.archivedAt) throw new UsageError("Bot is archived");
  if (!paseo) {
    if (!options.prompt) throw new Error("No daemon connection yet");
    syncSkills(bot);
    return createChatWithCli(bot, { ...options, prompt: options.prompt });
  }
  const issue = await providerIssue(paseo, bot);
  if (issue) throw new Error(issue);
  syncSkills(bot);
  const workspaceId = await ensureWorkspace(paseo, getBot(botId));
  const labels: Record<string, string> = { [BOT_LABEL]: bot.id };
  if (options.routineRunId) labels[RUN_LABEL] = options.routineRunId;
  if (options.task) {
    labels[TASK_LABEL] = options.task.id;
    labels[TASK_ROLE_LABEL] = options.task.role;
  }
  const agent = await paseo.workspaces.ref(workspaceId).agents.create({
    config: {
      provider: agentProvider(bot),
      ...(bot.modeId ? { modeId: bot.modeId } : {}),
      systemPrompt: buildSystemPrompt(bot, { routine: Boolean(options.routineRunId), task: options.task }),
    },
    title: (options.title ?? bot.name).slice(0, 200),
    labels,
    ...(options.task
      ? {
          metadata: {
            "paseo-bot.task": options.task.id,
            "paseo-bot.task-role": options.task.role,
          },
        }
      : {}),
    ...(options.prompt ? { prompt: options.prompt } : {}),
  });
  logEvent({ event: "chat.create", botId, ok: true, agentId: agent.id, via: "daemon", routineRunId: options.routineRunId ?? null, taskId: options.task?.id ?? null });
  return agent.id;
}

export async function listChats(paseo: PaseoApi, botId?: string): Promise<Chat[]> {
  const page = await paseo.agents.list({
    filter: botId
      ? { labels: { [BOT_LABEL]: botId }, includeBackground: true }
      : { includeBackground: true },
    page: { limit: 200 },
  });
  const chats: Chat[] = [];
  const runsByBot = new Map<string, Map<string, string>>();
  const runStatus = (owner: string, runId: string) => {
    if (!runsByBot.has(owner)) {
      let runs: { id: string; status: string }[] = [];
      try {
        runs = readRuns(owner);
      } catch {
        // Chats can outlive a deleted bot.
      }
      runsByBot.set(owner, new Map(runs.map((r) => [r.id, r.status])));
    }
    return runsByBot.get(owner)?.get(runId);
  };
  for (const { agent } of page.entries) {
    const labels = (agent.labels ?? {}) as Record<string, string>;
    const owner = labels[BOT_LABEL];
    if (!owner || agent.archivedAt) continue;
    chats.push({
      botId: owner,
      agentId: agent.id,
      workspaceId: agent.workspaceId ?? "",
      title: agent.title ?? "New chat",
      status: agent.status,
      waitingPermission: (agent.pendingPermissions?.length ?? 0) > 0,
      needsAnswer: labels[RUN_LABEL] ? runStatus(owner, labels[RUN_LABEL]) === "needs_answer" : false,
      updatedAt: agent.updatedAt,
      routineRunId: labels[RUN_LABEL] ?? null,
      taskId: labels[TASK_LABEL] ?? null,
    });
  }
  return chats.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
