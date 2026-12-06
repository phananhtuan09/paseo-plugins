import { chromium, expect, test } from "@playwright/test";
import {
  addRoutine,
  botDirExists,
  cliHome,
  cliUrl,
  createBot,
  deleteBot,
  noCliHome,
  noCliUrl,
  observe,
  onceAt,
  openBots,
  openRoutinesTab,
  paseo,
  poll,
  quickPrompt,
  readBotState,
  runId,
} from "./helpers";

// Unattended scheduling: the routine is created in the UI, every client is closed, the plugin is
// reloaded, and the due run starts with no daemon handle, so it goes through the `paseo` CLI.

async function createDueRoutine(baseURL: string, botName: string, prompt: string): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } })).newPage();
    await openBots(page);
    await createBot(page, botName);
    await openRoutinesTab(page);
    await addRoutine(page, { name: "Due once", prompt, schedule: { kind: "once", at: onceAt(2) } });
  } finally {
    await browser.close();
  }
}

test("[SCH-01] a due routine fires through the paseo CLI with no app open", async ({ browser }, info) => {
  const botName = `e2e-${runId}-cli`;
  await createDueRoutine(cliUrl, botName, `What is your name? Reply with only your name. Do not use tools.`);

  // No browser client is connected now; reload restarts the plugin, which has no daemon handle yet.
  await paseo(cliHome, ["plugin", "reload", "paseo-bot"]);
  const state = await poll(() => {
    const s = readBotState(cliHome, botName);
    return s?.runs.find((r) => ["done", "error", "needs_answer", "stopped"].includes(r.status)) ? s : null;
  }, 420_000, "the scheduled run to finish");
  const run = state.runs[0];

  const logs = await paseo(cliHome, ["plugin", "logs", "paseo-bot"]);
  const agents = await paseo(cliHome, ["ls", "--background", "--json"]);
  const agent = (JSON.parse(agents) as Record<string, unknown>[]).find((a) => JSON.stringify(a).includes(run.agentId ?? "no-agent"));
  const reply = run.agentId ? await paseo(cliHome, ["logs", run.agentId]) : "";

  // Fresh page after the run: the persisted result must render.
  const page = await (await browser.newContext({ baseURL: cliUrl })).newPage();
  await openBots(page);
  await page.getByTestId(`settings-${botName}`).click();
  await openRoutinesTab(page);
  const badge = page.getByTestId(`run-status-${run.id}`);
  await expect(badge).toBeVisible();

  const observations = {
    actualPath: "UI create bot + once routine -> close client -> paseo plugin reload -> scheduler tick -> paseo run -> runs.json / paseo ls / UI history",
    checks: [
      { id: "plugin_log_cli", source: "paseo plugin logs paseo-bot", expected: true, actual: logs.includes(`starting "${botName} · Due once" through the paseo CLI`) },
      { id: "agent_labels", source: "paseo ls --background --json", expected: true, actual: JSON.stringify(agent ?? {}).includes("paseo-bot-run") },
      { id: "run_status", source: "runs.json", expected: "done", actual: run.status },
      { id: "system_prompt_applied", source: "paseo logs <agent>", expected: true, actual: reply.includes(botName) },
      { id: "ui_status", source: "rendered run history after fresh load", expected: "Done", actual: (await badge.innerText()).trim() },
    ],
    cleanup: "INCOMPLETE",
  };
  try {
    await deleteBot(page, botName);
    observations.cleanup = botDirExists(cliHome, state.botId) ? "INCOMPLETE" : "COMPLETE";
  } finally {
    await observe(info, observations);
  }
  for (const c of observations.checks) expect(c.actual, c.id).toEqual(c.expected);
  expect(observations.cleanup).toBe("COMPLETE");
});

test("[SCH-02] a due routine ends as an error when neither $PASEO_CLI nor paseo is available", async ({ browser }, info) => {
  const botName = `e2e-${runId}-nocli`;
  await createDueRoutine(noCliUrl, botName, quickPrompt);

  await paseo(noCliHome, ["plugin", "reload", "paseo-bot"]);
  const state = await poll(() => {
    const s = readBotState(noCliHome, botName);
    return s?.runs.find((r) => r.status !== "running") ? s : null;
  }, 420_000, "the scheduled run to be recorded");
  const run = state.runs[0];

  const agents = JSON.parse(await paseo(noCliHome, ["ls", "--background", "--json"])) as Record<string, unknown>[];
  const plugins = await paseo(noCliHome, ["plugin", "ls"]);

  const page = await (await browser.newContext({ baseURL: noCliUrl })).newPage();
  await openBots(page);
  await page.getByTestId(`settings-${botName}`).click();
  await openRoutinesTab(page);
  const badge = page.getByTestId(`run-status-${run.id}`);
  await expect(badge).toBeVisible();

  const observations = {
    actualPath: "UI create bot + once routine -> close client -> paseo plugin reload -> scheduler tick -> CLI start fails -> runs.json / paseo ls / UI history",
    checks: [
      { id: "run_status", source: "runs.json", expected: "error", actual: run.status },
      { id: "run_has_error_note", source: "runs.json", expected: true, actual: Boolean(run.note && run.note.trim()) },
      { id: "note_is_missing_cli", source: "runs.json", expected: true, actual: /ENOENT|not found|no such file/i.test(run.note ?? "") },
      { id: "no_agent_created", source: "paseo ls --background --json", expected: 0, actual: agents.filter((a) => JSON.stringify(a).includes("paseo-bot-run")).length },
      { id: "plugin_still_running", source: "paseo plugin ls", expected: true, actual: /paseo-bot\s+running/.test(plugins) },
      { id: "ui_status", source: "rendered run history after fresh load", expected: "Failed", actual: (await badge.innerText()).trim() },
    ],
    runNote: run.note ?? null,
    cleanup: "INCOMPLETE",
  };
  try {
    await deleteBot(page, botName);
    observations.cleanup = botDirExists(noCliHome, state.botId) ? "INCOMPLETE" : "COMPLETE";
  } finally {
    await observe(info, observations);
  }
  for (const c of observations.checks) expect(c.actual, c.id).toEqual(c.expected);
  expect(observations.cleanup).toBe("COMPLETE");
});
