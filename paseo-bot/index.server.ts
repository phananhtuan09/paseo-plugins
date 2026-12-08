import type { PaseoApi } from "@getpaseo/client";
import type { PluginRpcContract } from "@getpaseo/plugin";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import type { ZodType, input as ZodInput, output as ZodOutput } from "zod";
import * as rpc from "./shared/contracts";
import { CHIEF_ID, TASK_LABEL, TASK_ROLE_LABEL } from "./shared/contracts";
import { createChat, listChats, systemPromptForCliAgent } from "./server/chat";
import { chiefProtocol, WORK_PROTOCOL } from "./server/protocol";
import { ensureChief, isChief, restoreChief } from "./server/chief";
import { UsageError } from "./server/errors";
import { logError, logEvent } from "./server/log";
import { bugReportTool, routineTools, skillTools } from "./server/tools";
import { chiefTools, reviewerTaskTools, verifierTaskTools, workerTaskTools } from "./server/task-tools";
import {
  finishTaskChatTurn,
  finishWorkerTurn,
  notePermissionDenied,
  overviewFor,
  archiveTask,
  reconcileTasks,
  setTaskNotifier,
  stopWakes,
} from "./server/tasks";
import {
  deleteRoutine,
  fireRoutine,
  listRoutines,
  listRuns,
  previewSchedule,
  reconcileRuns,
  rescheduleAll,
  saveRoutine,
  setPaused,
  stopRun,
  tick,
} from "./server/routines";
import {
  availableSkills,
  botIdForCwd,
  createBotRecord,
  deleteBotFiles,
  deleteSkill,
  getBot,
  importSkill,
  listBots,
  listSkills,
  publicBot,
  readAvatar,
  readMemory,
  readServiceCard,
  saveAvatar,
  saveBot,
  saveMemory,
  saveServiceCard,
  saveSkill,
  syncSkills,
} from "./server/store";

const TICK_MS = 20_000;
const READ_ONLY_RPC = /\.(list|get|preview|available)$/;

function requireName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Bot name is required");
  return trimmed;
}

export default function contribute(server: PluginServerContext) {
  // The daemon API is only handed to handlers and hooks, so the scheduler keeps the latest one.
  // Until one arrives, routines start through the `paseo` CLI (see server/chat.ts).
  let api: PaseoApi | null = null;
  const wake = (paseo: PaseoApi, source: string) => {
    if (!api) console.log(`[paseo-bot] scheduler got a daemon handle from ${source}`);
    api = paseo;
  };
  const runTick = () => {
    void tick(() => api)
      .then(() => reconcileTasks(api))
      .catch((error) => logError({ event: "scheduler.tick" }, error));
  };
  const timer = setInterval(runTick, TICK_MS);
  runTick();

  const archivedGuard = (botId: string) => {
    if (getBot(botId).archivedAt) throw new UsageError("Bot is archived");
  };

  // Every RPC is audited: changes always, reads only when they fail.
  function handle<I extends ZodType, O extends ZodType>(
    contract: PluginRpcContract<I, O>,
    handler: (input: ZodOutput<I>, context: PluginHandlerContext) => ZodInput<O> | Promise<ZodInput<O>>,
  ): void {
    // Typed by the wrapper's signature; the inner call works on the erased contract.
    server.handle(contract as PluginRpcContract, async (input, context) => {
      const raw = (input as { botId?: unknown }).botId;
      const entry = { event: "rpc", rpc: contract.name, botId: typeof raw === "string" ? raw : null };
      try {
        const output = await handler(input as ZodOutput<I>, context);
        if (!READ_ONLY_RPC.test(contract.name)) logEvent({ ...entry, ok: true });
        return output;
      } catch (error) {
        if (error instanceof UsageError) logEvent({ ...entry, ok: false, usageError: error.message });
        else logError(entry, error);
        throw error;
      }
    });
  }

  handle(rpc.botList, async ({}, { paseo }) => {
    wake(paseo, "rpc botList");
    try {
      await ensureChief(paseo);
    } catch (error) {
      logEvent({ event: "chief.ensure", botId: CHIEF_ID, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
    return { bots: listBots().map(publicBot) };
  });
  handle(rpc.botCreate, (input) => {
    const bot = createBotRecord({ ...input, name: requireName(input.name) });
    syncSkills(bot);
    return publicBot(bot);
  });
  handle(rpc.botUpdate, ({ botId, ...input }) => {
    const bot = getBot(botId);
    if (isChief(botId)) {
      // The owner edits Chief's Soul, model and approval mode; its name, provider and avatar stay built in.
      const updated = saveBot({
        ...bot,
        soul: input.soul,
        provider: input.provider,
        model: input.model,
        modeId: input.modeId,
        archivedAt: null,
      });
      syncSkills(updated);
      return publicBot(updated);
    }
    const updated = saveBot({ ...bot, ...input, name: requireName(input.name) });
    syncSkills(updated);
    return publicBot(updated);
  });
  handle(rpc.botArchive, ({ botId }) => {
    if (isChief(botId)) throw new UsageError("Chief cannot be archived");
    return publicBot(saveBot({ ...getBot(botId), archivedAt: new Date().toISOString() }));
  });
  handle(rpc.botPin, ({ botId, pinned }) => publicBot(saveBot({ ...getBot(botId), pinned })));
  handle(rpc.botRestore, ({ botId }) => {
    const bot = saveBot({ ...getBot(botId), archivedAt: null });
    rescheduleAll(botId);
    return publicBot(bot);
  });
  handle(rpc.botDelete, ({ botId }) => {
    if (isChief(botId)) throw new UsageError("Chief cannot be deleted");
    if (!getBot(botId).archivedAt) throw new Error("Archive the bot before deleting it");
    deleteBotFiles(botId);
    return { ok: true as const };
  });
  handle(rpc.chiefRestore, async ({}, { paseo }) => publicBot(await restoreChief(paseo)));
  handle(rpc.protocolGet, ({ botId }) => ({ text: botId && isChief(botId) ? chiefProtocol() : WORK_PROTOCOL }));

  handle(rpc.avatarSet, ({ botId, pngBase64 }) => {
    saveAvatar(botId, pngBase64);
    const bot = getBot(botId);
    return publicBot(saveBot({ ...bot, avatar: { ...bot.avatar, kind: "upload", url: undefined } }));
  });
  handle(rpc.avatarGet, ({ botId }) => ({ dataUri: readAvatar(botId) }));

  handle(rpc.memoryGet, ({ botId }) => readMemory(botId));
  handle(rpc.memorySave, ({ botId, content, baseRevision }) =>
    saveMemory(botId, content, baseRevision),
  );

  handle(rpc.serviceCardGet, ({ botId }) => readServiceCard(botId));
  handle(rpc.serviceCardSave, ({ botId, content, baseRevision }) =>
    saveServiceCard(botId, content, baseRevision),
  );

  handle(rpc.taskOverview, async ({}, { paseo }) => {
    wake(paseo, "rpc taskOverview");
    try {
      await ensureChief(paseo);
    } catch {
      // Chief appears as soon as a provider is ready.
    }
    return overviewFor(paseo);
  });

  handle(rpc.taskArchive, ({ taskId }, { paseo }) => archiveTask(paseo, taskId));

  handle(rpc.skillList, ({ botId }) => ({ skills: listSkills(botId) }));
  handle(rpc.skillSave, ({ botId, skill, previousName }) => {
    saveSkill(botId, skill, previousName);
    return { ok: true as const };
  });
  handle(rpc.skillDelete, ({ botId, name }) => {
    deleteSkill(botId, name);
    return { ok: true as const };
  });
  handle(rpc.skillAvailable, () => ({ skills: availableSkills() }));
  handle(rpc.skillImport, ({ botId, source, name }) => {
    importSkill(botId, source, name);
    return { ok: true as const };
  });

  handle(rpc.chatList, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc chatList");
    return { chats: await listChats(paseo, botId) };
  });
  handle(rpc.chatCreate, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc chatCreate");
    archivedGuard(botId);
    return { agentId: await createChat(paseo, botId) };
  });
  handle(rpc.chatArchive, async ({ agentId }, { paseo }) => {
    await paseo.agents.ref(agentId).archive();
    return { ok: true as const };
  });

  handle(rpc.routineList, ({ botId }) => ({ routines: listRoutines(botId) }));
  handle(rpc.schedulePreview, ({ schedule }) => previewSchedule(schedule));
  handle(rpc.routineSave, ({ botId, routine }) => saveRoutine(botId, routine));
  handle(rpc.routineDelete, ({ botId, routineId }) => {
    deleteRoutine(botId, routineId);
    return { ok: true as const };
  });
  handle(rpc.routinePause, ({ botId, routineId, paused }) =>
    setPaused(botId, routineId, paused),
  );
  handle(rpc.routineRunNow, async ({ botId, routineId }, { paseo }) => {
    wake(paseo, "rpc routineRunNow");
    archivedGuard(botId);
    return fireRoutine(paseo, botId, routineId);
  });
  handle(rpc.routineStopRun, async ({ botId, runId }, { paseo }) => {
    await stopRun(paseo, botId, runId);
    return { ok: true as const };
  });
  handle(rpc.runList, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc runList");
    await reconcileRuns(paseo, botId);
    return { runs: listRuns(botId) };
  });

  // Bot chats live in a hidden workspace, so the plugin notifies when one finishes or needs approval.
  const notify = async (
    botId: string,
    agent: { id: string; title: string | null },
    kind: string,
    body: string,
    key: string,
  ) => {
    try {
      const bot = getBot(botId);
      const result = await server.notifications.send({
        title: `${bot.name}: ${kind}`,
        body,
        key,
        open: { type: "agent", agentId: agent.id },
        data: { agentId: agent.id },
      });
      logEvent({ event: "notify", botId, ok: result.status === "sent", agentId: agent.id, kind, status: result.status });
    } catch (error) {
      logError({ event: "notify", botId, agentId: agent.id, kind }, error);
    }
  };
  const notifyTask = async (input: { title: string; body: string; key: string; agentId: string }) => {
    try {
      const result = await server.notifications.send({
        title: input.title,
        body: input.body,
        key: input.key,
        open: { type: "agent", agentId: input.agentId },
        data: { agentId: input.agentId },
      });
      logEvent({ event: "notify.task", botId: CHIEF_ID, ok: result.status === "sent", agentId: input.agentId, status: result.status });
    } catch (error) {
      logError({ event: "notify.task", botId: CHIEF_ID, agentId: input.agentId }, error);
    }
  };
  setTaskNotifier(({ taskId, question, agentId }) => {
    void notifyTask({
      title: "Chief: needs your answer",
      body: `${taskId}: ${question}`,
      key: `task-ask-${taskId}-${Date.now()}`,
      agentId,
    });
  });

  /** Adds clickable task ids under a Chief reply; Paseo's own transcript keeps the prose. */
  const appendTaskRefs = async (paseo: PaseoApi, agentId: string) => {
    try {
      const page = await paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
      const text = page.entries
        .filter((entry) => entry.item.type === "assistant_message")
        .map((entry) => (entry.item as { text: string }).text)
        .join("\n");
      const ids = [...new Set(text.match(/T-\d+/g) ?? [])];
      if (ids.length === 0) return;
      await paseo.agents.ref(agentId).timeline.append({
        type: "plugin",
        id: `task-refs-${Date.now()}`,
        kind: "task-refs",
        version: 1,
        data: { ids },
      });
    } catch (error) {
      logError({ event: "task.refs", agentId }, error);
    }
  };

  // Agents the CLI fallback starts in a bot's directory get the bot's system prompt here.
  server.addHook("agent.create.before", async ({ request }, { paseo }) => {
    wake(paseo, "agent.create.before");
    try {
      const botId = botIdForCwd(request.config.cwd);
      if (!botId || request.config.systemPrompt) return undefined;
      logEvent({ event: "agent.create.cli-prompt", botId, ok: true });
      return { ...request, config: { ...request.config, systemPrompt: systemPromptForCliAgent(botId) } };
    } catch (error) {
      logError({ event: "hook.agent.create.before" }, error);
      return undefined;
    }
  });
  // Every chat in a bot's directory can manage that bot's skills and routines itself.
  // Chief also gets its coordination and bot-management tools; task chats get their own tools.
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    wake(paseo, "agent.open.before");
    try {
      const botId = botIdForCwd(request.cwd);
      if (!botId) return undefined;
      const labels = request.labels;
      const taskId = labels[TASK_LABEL];
      const role = labels[TASK_ROLE_LABEL];
      const tools = [...skillTools(botId), ...routineTools(botId), bugReportTool(botId)];
      if (isChief(botId)) tools.push(...chiefTools(request.agentId, notifyTask));
      if (taskId && role === "worker") tools.push(...workerTaskTools(taskId));
      if (taskId && role === "verify") tools.push(...verifierTaskTools(taskId));
      if (taskId && role === "review") tools.push(...reviewerTaskTools(taskId));
      logEvent({ event: "agent.open", botId, ok: true, agentId: request.agentId, reason: request.reason, taskId: taskId ?? null });
      return { ...request, tools: [...request.tools, ...tools] };
    } catch (error) {
      logError({ event: "hook.agent.open.before", agentId: request.agentId }, error);
      return undefined;
    }
  });
  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
    wake(paseo, "agent.turn.after");
    const botId = botIdForCwd(agent.cwd);
    if (!botId) return;
    const taskId = typeof agent.metadata?.["paseo-bot.task"] === "string" ? (agent.metadata["paseo-bot.task"] as string) : null;
    const role = typeof agent.metadata?.["paseo-bot.task-role"] === "string" ? (agent.metadata["paseo-bot.task-role"] as string) : null;
    if (taskId && role) {
      // Task chats never notify the owner directly; Chief reports on their behalf.
      if (role === "worker") await finishWorkerTurn(paseo, agent.id, outcome.kind);
      else if (role === "verify" || role === "review") await finishTaskChatTurn(paseo, agent.id, role, outcome.kind);
      return;
    }
    if (outcome.kind === "canceled") return;
    const title = agent.title ?? "Chat";
    if (outcome.kind === "failed") {
      await notify(botId, agent, "failed", `${title}: ${outcome.error.message}`, `turn-${agent.id}-${turnId}`);
    } else {
      await notify(botId, agent, "finished", title, `turn-${agent.id}-${turnId}`);
      if (isChief(botId)) await appendTaskRefs(paseo, agent.id);
    }
  });
  server.addHook("agent.permission.before", async ({ agent, request }) => {
    const botId = botIdForCwd(agent.cwd);
    if (!botId) return;
    // Worker task chats keep their own approval; the owner hears from Chief instead.
    if (typeof agent.metadata?.["paseo-bot.task"] === "string") return;
    await notify(botId, agent, "needs approval", agent.title ?? "Chat", `permission-${agent.id}-${request.id}`);
  });
  server.addHook("agent.permission.after", async ({ agent, resolution }) => {
    if (resolution.behavior === "deny") notePermissionDenied(agent.id);
  });

  return () => {
    clearInterval(timer);
    stopWakes();
  };
}
