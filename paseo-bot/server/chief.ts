import type { PaseoApi } from "@getpaseo/client";
import { CHIEF_ID } from "../shared/contracts";
import { CHIEF_MEMORY_TEMPLATE, CHIEF_SOUL } from "./protocol";
import { logEvent } from "./log";
import { mergeChiefMemory } from "./chief-memory";
import {
  createBotRecord,
  getBot,
  readMemory,
  saveBot,
  saveMemory,
  type StoredBot,
} from "./store";

export const CHIEF_NAME = "Chief";

export const isChief = (botId: string): boolean => botId === CHIEF_ID;

interface ChiefDefaults {
  provider: string;
  model: string;
  modeId: string | null;
}

/** The first ready provider, its default model, and its Auto mode when it has one. */
async function defaultsFromProviders(paseo: PaseoApi): Promise<ChiefDefaults> {
  const snapshot = await paseo.providers.snapshot();
  const entry = snapshot.entries.find((candidate) => candidate.enabled && candidate.status === "ready");
  if (!entry) throw new Error("Chief needs a ready provider");
  const models = entry.models ?? [];
  const model = models.find((candidate) => candidate.isDefault)?.id ?? models[0]?.id ?? "";
  const modes = entry.modes ?? [];
  const auto = modes.find((mode) => mode.id === "auto" || /^auto\b/i.test(mode.label))?.id;
  return { provider: entry.provider, model, modeId: auto ?? entry.defaultModeId ?? null };
}

/** Creates the built-in Chief once, on the first daemon handle that can list providers. */
export async function ensureChief(paseo: PaseoApi): Promise<StoredBot> {
  let bot: StoredBot | null = null;
  try {
    bot = getBot(CHIEF_ID);
  } catch {
    // Not created yet.
  }
  if (bot) {
    if (bot.archivedAt) return saveBot({ ...bot, archivedAt: null });
    return bot;
  }
  const defaults = await defaultsFromProviders(paseo);
  const created = createBotRecord(
    {
      name: CHIEF_NAME,
      soul: CHIEF_SOUL,
      provider: defaults.provider,
      model: defaults.model,
      modeId: defaults.modeId,
      avatar: { kind: "pixel", seed: 7 },
      pinned: false,
    },
    { id: CHIEF_ID, memory: CHIEF_MEMORY_TEMPLATE },
  );
  logEvent({ event: "chief.create", botId: CHIEF_ID, ok: true, provider: created.provider, model: created.model });
  return created;
}

/** Restores the shipped Soul, model and starting memory sections; tasks and added memory stay. */
export async function restoreChief(paseo: PaseoApi): Promise<StoredBot> {
  const bot = getBot(CHIEF_ID);
  const defaults = await defaultsFromProviders(paseo);
  const memory = readMemory(CHIEF_ID);
  saveMemory(CHIEF_ID, mergeChiefMemory(memory.content), memory.revision);
  const restored = saveBot({
    ...bot,
    name: CHIEF_NAME,
    soul: CHIEF_SOUL,
    model: defaults.model,
    modeId: defaults.modeId,
    archivedAt: null,
  });
  logEvent({ event: "chief.restore", botId: CHIEF_ID, ok: true, model: defaults.model });
  return restored;
}
