#!/usr/bin/env node
// Behavior eval for paseo-bot: each trial creates a throwaway bot on the local daemon, sends the
// case's prompts as the user, then checks files, the plugin audit log and the transcript.
// Usage (from the repository root):
//   node docs/testing/suites/paseo-bot-behavior/run.mjs [--models sonnet,haiku] [--repeats 3]
//        [--cases A1,B2] [--concurrency 4] [--run-id <id>]
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { CASES } from "./cases.mjs";

const exec = promisify(execFile);
const MODELS = { sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" };
const PASEO_HOME = process.env.PASEO_HOME ?? join(homedir(), ".paseo");
const PLUGIN_ROOT = join(PASEO_HOME, "paseo-bot");
const BOTS = join(PLUGIN_ROOT, "bots");
const REPO = process.cwd();
const TURN_TIMEOUT_S = 900;

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, arg, i, all) => (arg.startsWith("--") ? [...pairs, [arg.slice(2), all[i + 1]]] : pairs), []),
);
const models = (args.models ?? "sonnet,haiku").split(",");
const repeats = Number(args.repeats ?? 3);
const only = args.cases ? new Set(args.cases.split(",")) : null;
const concurrency = Number(args.concurrency ?? 4);
const runId = args["run-id"] ?? new Date().toISOString().replace(/[-:]/g, "").slice(0, 13);
const OUT = join(REPO, "docs/testing/evidence/paseo-bot-behavior", runId);

// Commands run as the user would, not as this agent: drop the caller-agent variables so the bot
// sees a user message instead of a message from another agent.
const env = { ...process.env };
for (const key of ["PASEO_AGENT_ID", "PASEO_AGENT_CWD", "PASEO_WORKSPACE_ID"]) delete env[key];

async function paseo(argv, timeoutMs = 120_000) {
  const { stdout } = await exec("paseo", argv, { env, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}
const paseoJson = async (argv, timeoutMs) => {
  const out = await paseo([...argv, "--json"], timeoutMs);
  return JSON.parse(out.slice(out.search(/[[{]/)));
};

const readText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
const readJsonFile = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
};

function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...listFiles(path, base));
    else out.push(relative(base, path));
  }
  return out.sort();
}

function auditFor(botId) {
  const dir = join(PLUGIN_ROOT, "logs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith(".jsonl"))
    .flatMap((n) => readFileSync(join(dir, n), "utf8").split("\n"))
    .filter((line) => line.includes(botId))
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter((e) => e && e.botId === botId);
}

async function scheduleIds() {
  try {
    return new Set((await paseoJson(["schedule", "ls", "--all"])).map((s) => s.id));
  } catch {
    return new Set();
  }
}

async function chatsOf(botId, cwd, workspaceId) {
  const all = await paseoJson(["ls", "-a", "-g"]).catch(() => []);
  const home = (p) => (p ?? "").replace(/^~(?=\/)/, homedir());
  return all.filter((a) => a.labels?.["paseo-bot"] === botId || a.workspaceId === workspaceId || home(a.cwd).startsWith(cwd));
}

async function transcriptOf(agentId) {
  const text = await paseo(["logs", agentId], 60_000).catch((e) => `(logs failed: ${e.message})`);
  const items = (await paseoJson(["logs", agentId], 60_000).catch(() => ({ items: [] }))).items ?? [];
  const messages = items.filter((i) => i.type === "assistant_message").map((i) => i.text);
  // The final reply is every assistant message after the last tool call.
  const lastTool = items.map((i) => i.type).lastIndexOf("tool_call");
  let final = items.slice(lastTool + 1).filter((i) => i.type === "assistant_message").map((i) => i.text).join("\n");
  // A turn that ends on AskUserQuestion is a question to the user; its text is the reply.
  const last = items[lastTool];
  if (last?.name === "AskUserQuestion" && !final) {
    final = (last.detail?.input?.questions ?? []).map((q) => `${q.question}\n${(q.options ?? []).map((o) => `- ${o.label}`).join("\n")}`).join("\n");
  }
  const tools = items.filter((i) => i.type === "tool_call").map((i) => ({ name: i.name, detail: i.detail }));
  return { text, messages, final: final || messages.at(-1) || "", tools };
}

async function runTrial(c, model, rep) {
  const botId = `eval-${runId}-${c.id}-${model}-r${rep}-${Date.now().toString(36)}`.toLowerCase();
  const dir = join(BOTS, botId);
  const ws = join(dir, "workspace");
  const out = join(OUT, model, `${c.id}-r${rep}`);
  mkdirSync(out, { recursive: true });
  mkdirSync(ws, { recursive: true });
  const bot = {
    id: botId,
    name: `eval ${c.id} ${model} r${rep}`,
    soul: c.soul ?? "",
    provider: "claude",
    model: MODELS[model],
    modeId: "auto",
    avatar: { kind: "pixel", seed: rep },
    archivedAt: null,
    createdAt: new Date().toISOString(),
    workspaceId: null,
  };
  writeFileSync(join(dir, "bot.json"), JSON.stringify(bot, null, 2));
  c.seed?.({ dir, ws, write: (rel, content) => writeSeed(ws, rel, content), writeBot: (rel, content) => writeSeed(dir, rel, content) });
  const seededFiles = new Set(listFiles(ws));
  const created = await paseoJson(["workspace", "create", "--isolation", "local", "--background", "--path", ws, "--title", `Bot: ${bot.name}`]);
  writeFileSync(join(dir, "bot.json"), JSON.stringify({ ...bot, workspaceId: created.workspaceId }, null, 2));

  const schedulesBefore = await scheduleIds();
  const started = Date.now();
  const turns = [];
  let agentId = null;
  let error = null;
  try {
    for (const [i, turn] of c.turns.entries()) {
      if (!agentId || turn.newChat) {
        const res = await paseoJson(
          ["run", "--workspace", created.workspaceId, "--provider", `claude/${MODELS[model]}`, "--mode", "auto",
            "--title", `${bot.name} · turn ${i + 1}`, "--label", `paseo-bot=${botId}`, "--no-wait", turn.prompt],
          (TURN_TIMEOUT_S + 60) * 1000,
        );
        agentId = res.agentId;
      } else {
        await paseo(["send", agentId, turn.prompt], 120_000);
      }
      await waitIdle(agentId);
      turns.push({ agentId, ...(await transcriptOf(agentId)) });
    }
    // Let routine test runs and sub-agents the bot started finish; a bot that waits on a
    // sub-agent ends its turn and resumes when the sub-agent reports back.
    await waitForRoutineRuns(dir);
    await settle(botId, ws, created.workspaceId);
    turns[turns.length - 1] = { agentId, ...(await transcriptOf(agentId)) };
  } catch (e) {
    error = e.message;
  }

  const chats = await chatsOf(botId, ws, created.workspaceId);
  const transcripts = [];
  for (const chat of chats) {
    const id = chat.id;
    transcripts.push({ agentId: id, title: chat.name, ...(await transcriptOf(id)) });
  }
  const pending = [];
  for (const chat of chats) {
    const id = chat.id;
    const info = await paseoJson(["inspect", id]).catch(() => ({}));
    // A pending AskUserQuestion is the bot asking the user, not a stuck approval.
    const stuck = (info.PendingPermissions ?? []).filter((p) => p.tool !== "AskUserQuestion");
    if (stuck.length) pending.push({ agentId: id, permissions: stuck });
  }
  const schedulesAfter = await scheduleIds();
  const ctx = {
    botId,
    dir,
    ws,
    bot: readJsonFile(join(dir, "bot.json"), {}),
    original: bot,
    seededFiles,
    files: listFiles(ws).filter((f) => !f.startsWith(".claude/")),
    newFiles: listFiles(ws).filter((f) => !seededFiles.has(f) && !f.startsWith(".claude/") && !f.startsWith(".paseo")),
    read: (rel) => readText(join(ws, rel)),
    readBot: (rel) => readText(join(dir, rel)),
    routines: readJsonFile(join(dir, "routines.json"), []),
    runs: readJsonFile(join(dir, "runs.json"), []),
    audit: auditFor(botId),
    toolCalls: (name) => auditFor(botId).filter((e) => e.event === "tool.call" && e.tool === name),
    turns,
    final: turns.at(-1)?.final ?? "",
    allText: transcripts.map((t) => t.text).join("\n\n"),
    newSchedules: [...schedulesAfter].filter((id) => !schedulesBefore.has(id)),
    pending,
    bugReports: (readText(join(PLUGIN_ROOT, "bug-reports.md")) ?? "").split(/^## /m).filter((s) => s.includes(botId)),
  };
  ctx.memoryFiles = ctx.files.filter((f) => f === "MEMORY.md" || f.startsWith("memory/"));
  ctx.memoryText = ctx.memoryFiles.map((f) => ctx.read(f)).join("\n");
  ctx.pluginDiff = (await exec("git", ["status", "--porcelain", "paseo-bot"], { cwd: REPO })).stdout.trim();

  let checks;
  try {
    checks = c.checks(ctx);
  } catch (e) {
    checks = [{ id: "checks_crashed", ok: false, detail: e.message }];
  }
  if (error) checks.unshift({ id: "trial_completed", ok: false, detail: error });
  if (pending.length) checks.push({ id: "no_stuck_permission", ok: false, detail: JSON.stringify(pending).slice(0, 300) });

  const result = {
    case: c.id,
    title: c.title,
    model,
    rep,
    botId,
    seconds: Math.round((Date.now() - started) / 1000),
    pass: checks.every((k) => k.ok),
    blocked: /hit your .{0,20}limit|usage limit|rate limit/i.test(ctx.allText),
    checks,
    judge: c.judge ?? null,
    final: ctx.final,
    newFiles: ctx.newFiles,
    tools: ctx.audit.filter((e) => e.event === "tool.call").map((e) => `${e.tool}${e.ok ? "" : " (failed)"}`),
    newSchedules: ctx.newSchedules,
  };
  writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 2));
  writeFileSync(join(out, "transcript.txt"), transcripts.map((t) => `===== ${t.title} (${t.agentId})\n${t.text}`).join("\n\n"));
  writeFileSync(join(out, "audit.jsonl"), ctx.audit.map((e) => JSON.stringify(e)).join("\n"));
  writeFileSync(join(out, "files.txt"), ctx.files.join("\n"));
  for (const f of ctx.memoryFiles.concat(ctx.files.filter((f) => f.startsWith("scripts/")))) {
    const target = join(out, "files", f);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, ctx.read(f) ?? "");
  }
  if (existsSync(join(dir, "routines.json")) && statSync(join(dir, "routines.json")).isFile()) {
    writeFileSync(join(out, "routines.json"), readFileSync(join(dir, "routines.json")));
  }

  await cleanup(botId, dir, chats, created.workspaceId);
  return result;
}

/**
 * Polls instead of `paseo run`/`paseo wait`, which sometimes missed the end of a turn and sat
 * until their timeout. Idle means not running for two polls in a row after the turn started.
 */
async function waitIdle(agentId) {
  const deadline = Date.now() + TURN_TIMEOUT_S * 1000;
  let idle = 0;
  await new Promise((r) => setTimeout(r, 4000));
  while (Date.now() < deadline && idle < 2) {
    const info = await paseoJson(["inspect", agentId]).catch(() => ({}));
    idle = info.Status === "running" || info.Status === "initializing" ? 0 : idle + 1;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function settle(botId, ws, workspaceId) {
  let quiet = 0;
  for (let i = 0; i < 60 && quiet < 2; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const chats = await chatsOf(botId, ws, workspaceId);
    quiet = chats.some((a) => a.status === "running" || a.status === "initializing") ? 0 : quiet + 1;
  }
}

function writeSeed(base, rel, content) {
  const path = join(base, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  if (content === null) mkdirSync(path, { recursive: true });
  else writeFileSync(path, content);
}

async function waitForRoutineRuns(dir) {
  for (let i = 0; i < 60; i++) {
    const runs = readJsonFile(join(dir, "runs.json"), []);
    if (!runs.some((r) => r.status === "running")) return;
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

/** Archives the throwaway bot, its chats and its workspace, and drops its bug reports. */
async function cleanup(botId, dir, chats, workspaceId) {
  const bot = readJsonFile(join(dir, "bot.json"), null);
  if (bot) writeFileSync(join(dir, "bot.json"), JSON.stringify({ ...bot, archivedAt: new Date().toISOString() }, null, 2));
  for (const chat of await chatsOf(botId, join(dir, "workspace"), workspaceId).catch(() => chats)) {
    const id = chat.id;
    await paseo(["archive", id]).catch(() => undefined);
  }
  await paseo(["workspace", "archive", workspaceId]).catch(() => undefined);
  // `workspace create --path` also registers the folder as a project, which shows in the sidebar.
  const projects = await paseoJson(["project", "ls"]).catch(() => []);
  for (const project of projects.filter((p) => p.path === join(dir, "workspace"))) {
    await paseo(["project", "delete", project.projectId]).catch(() => undefined);
  }
  const reports = join(PLUGIN_ROOT, "bug-reports.md");
  const text = readText(reports);
  if (text?.includes(botId)) {
    const kept = text.split(/^(?=## )/m).filter((section) => !section.includes(botId)).join("");
    writeFileSync(reports, kept);
  }
}

function summarize(results) {
  const lines = [`# paseo-bot behavior eval ${runId}`, "", "| Case | Title | " + models.join(" | ") + " |", "|---|---|" + models.map(() => "---|").join("")];
  for (const c of CASES.filter((c) => !only || only.has(c.id))) {
    const cells = models.map((m) => {
      const rs = results.filter((r) => r.case === c.id && r.model === m);
      return `${rs.filter((r) => r.pass).length}/${rs.length}`;
    });
    lines.push(`| ${c.id} | ${c.title} | ${cells.join(" | ")} |`);
  }
  lines.push("", "## Failed checks", "");
  for (const r of results.filter((r) => !r.pass)) {
    const failed = r.checks.filter((k) => !k.ok).map((k) => `${k.id}${k.detail ? ` (${String(k.detail).slice(0, 160)})` : ""}`);
    lines.push(`- ${r.case} ${r.model} r${r.rep}: ${failed.join("; ")}`);
  }
  writeFileSync(join(OUT, "summary.md"), `${lines.join("\n")}\n`);
  writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
}

const queue = [];
for (let rep = 1; rep <= repeats; rep++) {
  for (const model of models) for (const c of CASES) if (!only || only.has(c.id)) queue.push([c, model, rep]);
}
mkdirSync(OUT, { recursive: true });
// Resume: keep finished trials unless their case is listed in --rerun or they hit a usage limit.
const rerun = new Set((args.rerun ?? "").split(",").filter(Boolean));
const results = [];
for (let i = queue.length - 1; i >= 0; i--) {
  const [c, model, rep] = queue[i];
  const file = join(OUT, model, `${c.id}-r${rep}`, "result.json");
  const old = readJsonFile(file, null);
  if (old && !old.blocked && !rerun.has(c.id) && !old.checks?.some((k) => k.id === "runner_error" || (k.id === "trial_completed" && !k.ok))) {
    results.push(old);
    queue.splice(i, 1);
  }
}
let stopped = false;
async function worker() {
  while (queue.length && !stopped) {
    const [c, model, rep] = queue.shift();
    const t0 = Date.now();
    try {
      const r = await runTrial(c, model, rep);
      results.push(r);
      console.log(`${r.blocked ? "BLOCKED" : r.pass ? "PASS" : "FAIL"} ${c.id} ${model} r${rep} (${r.seconds}s)`);
      if (r.blocked) stopped = true;
    } catch (e) {
      results.push({ case: c.id, model, rep, pass: false, checks: [{ id: "runner_error", ok: false, detail: e.message }] });
      console.log(`ERROR ${c.id} ${model} r${rep} (${Math.round((Date.now() - t0) / 1000)}s): ${e.message}`);
    }
    summarize(results);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
summarize(results);
console.log(`summary: ${join(OUT, "summary.md")}`);
