import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Keep every file this test writes inside a throwaway daemon home.
process.env.PASEO_HOME = mkdtempSync(join(tmpdir(), "paseo-bot-chief-test-"));

const { createBotRecord, getBot, ROOT } = await import("./store.ts");
const { chiefTools } = await import("./task-tools.ts");
const { CHIEF_ID } = await import("../shared/contracts.ts");

const context = {
  agent: { id: "chief-chat" },
  paseo: {},
  signal: new AbortController().signal,
} as never;

test("Chief edits another bot's Soul and memory without touching its model or approval mode, and audits each change", async () => {
  const bot = createBotRecord({
    name: "Audit Bot",
    soul: "old soul",
    provider: "claude",
    model: "claude-haiku-5-5",
    modeId: "auto",
    avatar: { kind: "pixel", seed: 1 },
    pinned: false,
  });
  const tools = chiefTools("chief-chat", async () => undefined);
  // No Chief tool can name a model or an approval mode.
  assert.equal(
    tools.some((tool) => /model|approval|mode/i.test(tool.name)),
    false,
  );

  const soulTool = tools.find((tool) => tool.name === "bot_set_soul");
  const memoryTool = tools.find((tool) => tool.name === "bot_set_memory");
  assert.ok(soulTool);
  assert.ok(memoryTool);

  const soulResult = await soulTool.execute({ bot: bot.name, soul: "new soul" }, context);
  assert.notEqual(soulResult.isError, true);
  const memoryResult = await memoryTool.execute({ bot: bot.id, content: "# Memory\n" }, context);
  assert.notEqual(memoryResult.isError, true);

  const fresh = getBot(bot.id);
  assert.equal(fresh.soul, "new soul");
  assert.equal(fresh.model, "claude-haiku-5-5");
  assert.equal(fresh.modeId, "auto");

  const log = readFileSync(join(ROOT, "logs", `${new Date().toISOString().slice(0, 10)}.jsonl`), "utf8");
  const changes = log
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { event?: string; actorAgentId?: string })
    .filter((entry) => entry.event === "chief.bot-change");
  assert.equal(changes.length, 2);
  assert.equal(changes[0].actorAgentId, "chief-chat");
  assert.notEqual(CHIEF_ID, bot.id);
});
