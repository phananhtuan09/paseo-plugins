import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import * as rpc from "./shared/contracts";
import { createChat, listChats, systemPromptForCliAgent } from "./server/chat";
import { WORK_PROTOCOL } from "./server/protocol";
import { routineTools, skillTools } from "./server/tools";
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
    if (getBot(botId).archivedAt) throw new Error("Bot is archived");
  };

  server.handle(rpc.botList, ({}, { paseo }) => {
    wake(paseo, "rpc botList");
    return { bots: listBots().map(publicBot) };
  });
  server.handle(rpc.botCreate, (input) => {
    const bot = createBotRecord({ ...input, name: requireName(input.name) });
    syncSkills(bot);
    return publicBot(bot);
  });
  server.handle(rpc.botUpdate, ({ botId, ...input }) => {
    const bot = getBot(botId);
    const updated = saveBot({ ...bot, ...input, name: requireName(input.name) });
    syncSkills(updated);
    return publicBot(updated);
  });
  server.handle(rpc.botArchive, ({ botId }) =>
    publicBot(saveBot({ ...getBot(botId), archivedAt: new Date().toISOString() })),
  );
  server.handle(rpc.botRestore, ({ botId }) => {
    const bot = saveBot({ ...getBot(botId), archivedAt: null });
    rescheduleAll(botId);
    return publicBot(bot);
  });
  server.handle(rpc.botDelete, ({ botId }) => {
    if (!getBot(botId).archivedAt) throw new Error("Archive the bot before deleting it");
    deleteBotFiles(botId);
    return { ok: true as const };
  });
  server.handle(rpc.protocolGet, () => ({ text: WORK_PROTOCOL }));

  server.handle(rpc.avatarSet, ({ botId, pngBase64 }) => {
    saveAvatar(botId, pngBase64);
    const bot = getBot(botId);
    return publicBot(saveBot({ ...bot, avatar: { ...bot.avatar, kind: "upload", url: undefined } }));
  });
  server.handle(rpc.avatarGet, ({ botId }) => ({ dataUri: readAvatar(botId) }));

  server.handle(rpc.memoryGet, ({ botId }) => readMemory(botId));
  server.handle(rpc.memorySave, ({ botId, content, baseRevision }) =>
    saveMemory(botId, content, baseRevision),
  );

  server.handle(rpc.skillList, ({ botId }) => ({ skills: listSkills(botId) }));
  server.handle(rpc.skillSave, ({ botId, skill, previousName }) => {
    saveSkill(botId, skill, previousName);
    return { ok: true as const };
  });
  server.handle(rpc.skillDelete, ({ botId, name }) => {
    deleteSkill(botId, name);
    return { ok: true as const };
  });
  server.handle(rpc.skillAvailable, () => ({ skills: availableSkills() }));
  server.handle(rpc.skillImport, ({ botId, source, name }) => {
    importSkill(botId, source, name);
    return { ok: true as const };
  });

  server.handle(rpc.chatList, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc chatList");
    return { chats: await listChats(paseo, botId) };
  });
  server.handle(rpc.chatCreate, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc chatCreate");
    archivedGuard(botId);
    return { agentId: await createChat(paseo, botId) };
  });
  server.handle(rpc.chatArchive, async ({ agentId }, { paseo }) => {
    await paseo.agents.ref(agentId).archive();
    return { ok: true as const };
  });

  server.handle(rpc.routineList, ({ botId }) => ({ routines: listRoutines(botId) }));
  server.handle(rpc.schedulePreview, ({ schedule }) => previewSchedule(schedule));
  server.handle(rpc.routineSave, ({ botId, routine }) => saveRoutine(botId, routine));
  server.handle(rpc.routineDelete, ({ botId, routineId }) => {
    deleteRoutine(botId, routineId);
    return { ok: true as const };
  });
  server.handle(rpc.routinePause, ({ botId, routineId, paused }) =>
    setPaused(botId, routineId, paused),
  );
  server.handle(rpc.routineRunNow, async ({ botId, routineId }, { paseo }) => {
    wake(paseo, "rpc routineRunNow");
    archivedGuard(botId);
    return fireRoutine(paseo, botId, routineId);
  });
  server.handle(rpc.routineStopRun, async ({ botId, runId }, { paseo }) => {
    await stopRun(paseo, botId, runId);
    return { ok: true as const };
  });
  server.handle(rpc.runList, async ({ botId }, { paseo }) => {
    wake(paseo, "rpc runList");
    await reconcileRuns(paseo, botId);
    return { runs: listRuns(botId) };
  });

  // Agents the CLI fallback starts in a bot's directory get the bot's system prompt here.
  server.addHook("agent.create.before", async ({ request }, { paseo }) => {
    wake(paseo, "agent.create.before");
    const botId = botIdForCwd(request.config.cwd);
    if (!botId || request.config.systemPrompt) return undefined;
    return { ...request, config: { ...request.config, systemPrompt: systemPromptForCliAgent(botId) } };
  });
  // Every chat in a bot's directory can manage that bot's skills and routines itself.
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    wake(paseo, "agent.open.before");
    const botId = botIdForCwd(request.cwd);
    if (!botId) return undefined;
    return { ...request, tools: [...request.tools, ...skillTools(botId), ...routineTools(botId)] };
  });
  server.addHook("agent.turn.after", async (_payload, { paseo }) => {
    wake(paseo, "agent.turn.after");
  });

  return () => clearInterval(timer);
}
