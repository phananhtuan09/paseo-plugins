import type { PaseoApi } from "@getpaseo/client";
import type { PluginRpcContract } from "@getpaseo/plugin";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import type { ZodType, input as ZodInput, output as ZodOutput } from "zod";
import * as rpc from "./shared/contracts";
import { createChat, listChats, systemPromptForCliAgent } from "./server/chat";
import { WORK_PROTOCOL } from "./server/protocol";
import { UsageError } from "./server/errors";
import { logError, logEvent } from "./server/log";
import { bugReportTool, routineTools, skillTools } from "./server/tools";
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
  saveAvatar,
  saveBot,
  saveMemory,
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
  const runTick = () => void tick(() => api);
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

  handle(rpc.botList, ({}, { paseo }) => {
    wake(paseo, "rpc botList");
    return { bots: listBots().map(publicBot) };
  });
  handle(rpc.botCreate, (input) => {
    const bot = createBotRecord({ ...input, name: requireName(input.name) });
    syncSkills(bot);
    return publicBot(bot);
  });
  handle(rpc.botUpdate, ({ botId, ...input }) => {
    const bot = getBot(botId);
    const updated = saveBot({ ...bot, ...input, name: requireName(input.name) });
    syncSkills(updated);
    return publicBot(updated);
  });
  handle(rpc.botArchive, ({ botId }) =>
    publicBot(saveBot({ ...getBot(botId), archivedAt: new Date().toISOString() })),
  );
  handle(rpc.botPin, ({ botId, pinned }) => publicBot(saveBot({ ...getBot(botId), pinned })));
  handle(rpc.botRestore, ({ botId }) => {
    const bot = saveBot({ ...getBot(botId), archivedAt: null });
    rescheduleAll(botId);
    return publicBot(bot);
  });
  handle(rpc.botDelete, ({ botId }) => {
    if (!getBot(botId).archivedAt) throw new Error("Archive the bot before deleting it");
    deleteBotFiles(botId);
    return { ok: true as const };
  });
  handle(rpc.protocolGet, () => ({ text: WORK_PROTOCOL }));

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
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    wake(paseo, "agent.open.before");
    try {
      const botId = botIdForCwd(request.cwd);
      if (!botId) return undefined;
      logEvent({ event: "agent.open", botId, ok: true, agentId: request.agentId, reason: request.reason });
      return {
        ...request,
        tools: [...request.tools, ...skillTools(botId), ...routineTools(botId), bugReportTool(botId)],
      };
    } catch (error) {
      logError({ event: "hook.agent.open.before", agentId: request.agentId }, error);
      return undefined;
    }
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
  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
    wake(paseo, "agent.turn.after");
    const botId = botIdForCwd(agent.cwd);
    if (!botId || outcome.kind === "canceled") return;
    const title = agent.title ?? "Chat";
    if (outcome.kind === "failed") {
      await notify(botId, agent, "failed", `${title}: ${outcome.error.message}`, `turn-${agent.id}-${turnId}`);
    } else {
      await notify(botId, agent, "finished", title, `turn-${agent.id}-${turnId}`);
    }
  });
  server.addHook("agent.permission.before", async ({ agent, request }) => {
    const botId = botIdForCwd(agent.cwd);
    if (!botId) return;
    await notify(botId, agent, "needs approval", agent.title ?? "Chat", `permission-${agent.id}-${request.id}`);
  });

  return () => clearInterval(timer);
}
