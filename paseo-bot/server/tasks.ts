import type { PaseoApi } from "@getpaseo/client";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import {
  CHIEF_ID,
  type ChiefChat,
  type Task,
  type TaskContract,
  type TaskReport,
  type TaskRisk,
  type TaskSignals,
  type TaskStatus,
} from "../shared/contracts";
import { createChat, listChats, paseoCli } from "./chat";
import { UsageError } from "./errors";
import { errorMessage, logEvent } from "./log";
import { getBot, listBots, readMemory, readServiceCard, ROOT, workDir } from "./store";
import {
  type AgentState,
  botBusy,
  buildSignals,
  canReopen,
  contractAutoApproves,
  criterionText,
  effectiveRisk,
  groupOf,
  harnessBlocked,
  isTerminal,
  nextTaskId,
  parseTaskReport,
  planWake,
  RISK_RANK,
  shouldWake,
  stallReason,
  startableTasks,
  summarizeTasks,
  transition,
  verificationTier,
  visibleTasks,
} from "./task-logic";

const TASKS_FILE = join(ROOT, "tasks.json");
export const WAKE_WINDOW_MS = 2 * 60_000;

// ---- ledger

function readJsonFile<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    const backup = `${path}.corrupt-${Date.now()}`;
    try {
      renameSync(path, backup);
    } catch {
      // Keep the original when it cannot be moved.
    }
    console.error(`[paseo-bot] could not read ${path}; kept as ${backup}:`, error);
    return fallback;
  }
}

function writeJsonFile(path: string, value: unknown): void {
  mkdirSync(ROOT, { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}

export function readTasks(): Task[] {
  return readJsonFile<Task[]>(TASKS_FILE, []);
}

function writeTasks(tasks: Task[]): void {
  writeJsonFile(TASKS_FILE, tasks);
}

export function getTask(id: string): Task {
  const task = readTasks().find((entry) => entry.id === id);
  if (!task) throw new UsageError(`Task not found: ${id}`);
  return task;
}

export function taskForAgent(agentId: string, role?: string): Task | null {
  return (
    readTasks().find((task) =>
      role === "verify"
        ? task.verifyAgentId === agentId
        : role === "review"
          ? task.reviewAgentId === agentId
          : task.workerAgentId === agentId,
    ) ?? null
  );
}

let chain: Promise<unknown> = Promise.resolve();

/** Serializes ledger mutations; handlers await network calls between reads and writes. */
function locked<T>(fn: () => Promise<T> | T): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function saveTask(tasks: Task[], task: Task): Task[] {
  return tasks.map((entry) => (entry.id === task.id ? task : entry));
}

function updateTask(id: string, change: (task: Task, tasks: Task[]) => Task): Promise<Task> {
  return locked(() => {
    const tasks = readTasks();
    const task = tasks.find((entry) => entry.id === id);
    if (!task) throw new UsageError(`Task not found: ${id}`);
    const next = change(task, tasks);
    writeTasks(saveTask(tasks, next));
    return next;
  });
}

// ---- wake batching

export type TaskNotifier = (input: { taskId: string; question: string; agentId: string }) => void;
let notifier: TaskNotifier | null = null;

/** The server entry supplies Paseo notifications; tests and CLI-only paths can leave it unset. */
export function setTaskNotifier(fn: TaskNotifier | null): void {
  notifier = fn;
}

interface WakeState {
  lastSentAt: number;
  queued: string[];
  timer: NodeJS.Timeout | null;
  paseo: PaseoApi | null;
}

const wakes = new Map<string, WakeState>();
/** One wake message per Chief chat per 2 minutes, carrying every event in that window. */
export const wakeWindowMs = WAKE_WINDOW_MS;

async function sendToAgent(paseo: PaseoApi | null, agentId: string, text: string): Promise<void> {
  if (paseo) {
    try {
      await paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "queue" });
      return;
    } catch (error) {
      // A closed chat rejects the SDK call; the CLI resumes it through the same daemon.
      logEvent({ event: "agent.send", ok: false, agentId, error: errorMessage(error) });
    }
  }
  await paseoCli(["send", agentId, "--no-wait", "--behavior", "queue", text]);
}

function flushWake(chiefAgentId: string): void {
  const state = wakes.get(chiefAgentId);
  if (!state || state.queued.length === 0) return;
  const lines = state.queued.splice(0);
  const text = [
    "[paseo-bot] Task events since your last update:",
    ...lines.map((line) => `- ${line}`),
    "",
    "Use task_list for the ledger. Reply to a worker with task_answer; ask the owner with task_ask_user only when you cannot decide.",
  ].join("\n");
  state.lastSentAt = Date.now();
  logEvent({ event: "chief.wake", botId: CHIEF_ID, ok: true, agentId: chiefAgentId, events: lines.length });
  void sendToAgent(state.paseo, chiefAgentId, text).catch((error) => {
    logEvent({ event: "chief.wake", botId: CHIEF_ID, ok: false, agentId: chiefAgentId, error: errorMessage(error) });
  });
}

/** Sends the first event at once and groups the rest into the same 2-minute window. */
export function wakeChief(paseo: PaseoApi | null, chiefAgentId: string, line: string): void {
  let state = wakes.get(chiefAgentId);
  if (!state) {
    state = { lastSentAt: 0, queued: [], timer: null, paseo };
    wakes.set(chiefAgentId, state);
  }
  if (paseo) state.paseo = paseo;
  const plan = planWake(state.lastSentAt, Date.now(), WAKE_WINDOW_MS);
  if (plan.sendNow) {
    state.queued.push(line);
    flushWake(chiefAgentId);
    return;
  }
  state.queued.push(line);
  if (!state.timer) {
    state.timer = setTimeout(() => {
      const current = wakes.get(chiefAgentId);
      if (!current) return;
      current.timer = null;
      flushWake(chiefAgentId);
    }, plan.delayMs);
    state.timer.unref?.();
  }
}

export function stopWakes(): void {
  for (const state of wakes.values()) {
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
  }
  wakes.clear();
}

// ---- creating and starting tasks

export interface AssignInput {
  chiefAgentId: string;
  botId: string;
  objective: string;
  why: string;
  criteria: string[];
  risk: TaskRisk;
  inputs?: string[];
  dependsOn?: string[];
}

function taskBrief(task: Task, tasks: Task[]): string {
  const dependencies = task.dependsOn
    .map((id) => tasks.find((entry) => entry.id === id))
    .filter((entry): entry is Task => Boolean(entry));
  const lines = [
    `# ${task.id} · ${task.objective}`,
    "",
    `Why it matters: ${task.why}`,
    "",
    "Done when:",
    ...task.criteria.map((criterion, index) => `${index + 1}. ${criterion}`),
    "",
    `Risk: ${task.risk}`,
    task.inputs && task.inputs.length > 0 ? `Inputs: ${task.inputs.join(", ")}` : "",
    dependencies.length > 0
      ? [
          "Completed earlier tasks:",
          ...dependencies.map(
            (dependency) =>
              `- ${dependency.id} (${dependency.botName}): ${dependency.report?.summary ?? dependency.note ?? "no summary"}${
                dependency.report?.artifacts.length ? ` Artifacts: ${dependency.report.artifacts.join(", ")}` : ""
              }`,
          ),
        ].join("\n")
      : "",
    "",
    "Call task_contract before you start, referencing each criterion by its number above with at least one check, then do the work and call task_report when you finish.",
  ];
  return lines.join("\n");
}

function newTask(input: AssignInput, tasks: Task[]): Task {
  const bot = getBot(input.botId);
  if (bot.archivedAt) throw new UsageError(`${bot.name} is archived`);
  if (bot.id === CHIEF_ID) throw new UsageError("Chief coordinates; assign the task to another bot");
  if (!input.objective.trim()) throw new UsageError("Task objective is required");
  const criteria = input.criteria.map((criterion) => criterion.trim()).filter(Boolean);
  if (criteria.length === 0) throw new UsageError("Task needs at least one done criterion");
  for (const id of input.dependsOn ?? []) {
    if (!tasks.some((task) => task.id === id)) throw new UsageError(`Dependency not found: ${id}`);
  }
  const now = new Date().toISOString();
  return {
    id: nextTaskId(tasks.map((task) => task.id)),
    chiefAgentId: input.chiefAgentId,
    botId: bot.id,
    botName: bot.name,
    objective: input.objective.trim(),
    why: input.why.trim(),
    inputs: input.inputs ?? [],
    criteria,
    risk: input.risk,
    dependsOn: input.dependsOn ?? [],
    status: "queued",
    contract: null,
    report: null,
    signals: null,
    verification: { tier: input.risk, state: "none", note: "", evidence: [] },
    workerAgentId: null,
    verifyAgentId: null,
    reviewAgentId: null,
    reworkCount: 0,
    needsUser: false,
    question: null,
    note: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    endedAt: null,
    history: [{ at: now, from: null, to: "queued", note: `Assigned by Chief to ${bot.name}` }],
  };
}

export function assignTask(paseo: PaseoApi | null, input: AssignInput): Promise<Task> {
  return locked(async () => {
    const tasks = readTasks();
    let task = newTask(input, tasks);
    writeTasks([...tasks, task]);
    logEvent({ event: "task.assign", botId: task.botId, ok: true, taskId: task.id, risk: task.risk });
    await startReadyTasksLocked(paseo);
    task = getTask(task.id);
    return task;
  });
}

async function startReadyTasksLocked(paseo: PaseoApi | null): Promise<void> {
  for (let guard = 0; guard < 20; guard++) {
    const tasks = readTasks();
    const next = startableTasks(tasks)[0];
    if (!next) return;
    const attempted = transition(next, "working", `Started on ${next.botName}`, new Date());
    attempted.startedAt = attempted.startedAt ?? new Date().toISOString();
    writeTasks(saveTask(tasks, attempted));
    try {
      const agentId = await createChat(paseo, next.botId, {
        prompt: taskBrief(attempted, tasks),
        title: `${next.id} · ${next.objective}`,
        task: { id: next.id, role: "worker" },
      });
      const started = updateStartedTask(next.id, agentId);
      logEvent({ event: "task.start", botId: next.botId, ok: true, taskId: next.id, agentId });
      if (started.status !== "working") return;
    } catch (error) {
      const failed = transition(getTask(next.id), "failed", `Could not start: ${errorMessage(error)}`);
      writeTasks(saveTask(readTasks(), failed));
      logEvent({ event: "task.start", botId: next.botId, ok: false, taskId: next.id, error: errorMessage(error) });
      wakeChief(paseo, next.chiefAgentId, `${next.id} failed to start: ${errorMessage(error)}`);
    }
  }
}

function updateStartedTask(id: string, agentId: string): Task {
  const tasks = readTasks();
  const task = tasks.find((entry) => entry.id === id);
  if (!task) throw new UsageError(`Task not found: ${id}`);
  const next = { ...task, workerAgentId: agentId, updatedAt: new Date().toISOString() };
  writeTasks(saveTask(tasks, next));
  return next;
}

export function startReadyTasks(paseo: PaseoApi | null): Promise<void> {
  return locked(() => startReadyTasksLocked(paseo));
}

// ---- contract and reports

export interface ContractInput {
  plan: string;
  scope: string[];
  criteria: { number: number; criterion?: string; checks: string[] }[];
  riskyActions?: string[];
  risk: TaskRisk;
}

export function recordContract(
  paseo: PaseoApi | null,
  agentId: string,
  input: ContractInput,
): Promise<{ task: Task; approved: boolean; message: string }> {
  return locked(() => {
    const tasks = readTasks();
    const task = tasks.find((entry) => entry.workerAgentId === agentId);
    if (!task) throw new UsageError("This chat is not a worker task chat");
    if (task.status !== "working" && task.status !== "input-required" && task.status !== "blocked") {
      throw new UsageError(`Task ${task.id} is ${task.status}; it cannot take a contract now`);
    }
    if (task.contract?.status === "approved") throw new UsageError(`Task ${task.id} already has an approved contract`);
    if (RISK_RANK[input.risk] < RISK_RANK[task.risk]) {
      throw new UsageError(`Risk cannot be lowered below ${task.risk}`);
    }
    for (const entry of input.criteria) {
      if (!Number.isInteger(entry.number) || entry.number < 1 || entry.number > task.criteria.length) {
        throw new UsageError(
          `Criterion number ${entry.number} is out of range for ${task.id}; use 1-${task.criteria.length}.`,
        );
      }
    }
    const contract: TaskContract = {
      plan: input.plan.trim(),
      scope: input.scope.map((entry) => entry.trim()).filter(Boolean),
      criteria: input.criteria.map((entry) => ({
        number: entry.number,
        criterion: (entry.criterion ?? "").trim(),
        checks: entry.checks.map((check) => check.trim()).filter(Boolean),
      })),
      riskyActions: (input.riskyActions ?? []).map((action) => action.trim()).filter(Boolean),
      risk: effectiveRisk(task, input.risk),
      status: "pending",
      at: new Date().toISOString(),
    };
    const approved = contractAutoApproves(task, contract);
    contract.status = approved ? "approved" : "pending";
    const at = new Date().toISOString();
    let next: Task = {
      ...task,
      risk: contract.risk,
      contract,
      verification: { ...task.verification, tier: contract.risk },
      updatedAt: at,
      history: [
        ...task.history,
        {
          at,
          from: task.status,
          to: approved ? task.status : "blocked",
          note: approved ? "Contract auto-approved" : "Contract needs Chief's approval",
        },
      ],
    };
    if (!approved) {
      next = { ...next, status: "blocked", needsUser: false, note: "Contract needs Chief's approval" };
    } else {
      next = { ...next, status: "working", note: "Contract approved" };
    }
    writeTasks(saveTask(tasks, next));
    logEvent({ event: "task.contract", botId: task.botId, ok: true, taskId: task.id, approved });
    if (!approved) wakeChief(paseo, task.chiefAgentId, `${task.id} (${task.botName}) asks for contract approval: ${contract.plan || "no plan"}`);
    return {
      task: next,
      approved,
      message: approved
        ? "Contract approved. Work now, then call task_report."
        : "Contract needs Chief's approval. End your turn and wait for Chief.",
    };
  });
}

export interface ReportInput {
  status: "completed" | "input-required" | "blocked" | "failed";
  summary: string;
  criteria?: { criterion: string; evidence: string; passed?: boolean }[];
  artifacts?: string[];
  notVerified?: string;
  question?: string;
}

export function recordReport(
  paseo: PaseoApi | null,
  agentId: string,
  input: ReportInput,
): Promise<Task> {
  return locked(() => {
    const tasks = readTasks();
    const task = tasks.find((entry) => entry.workerAgentId === agentId);
    if (!task) throw new UsageError("This chat is not a worker task chat");
    if (task.status === "completed" || task.status === "canceled") throw new UsageError(`Task ${task.id} is already ${task.status}`);
    if (readServiceCard(task.botId).content.trim().length === 0) {
      throw new UsageError(
        "Service card missing: memory/service-card.md is empty. Write it first with what you can do, the inputs you need, " +
          "the checks you must run and your working folders (list only checks you have actually run), then call task_report again.",
      );
    }
    if (input.status === "completed" && task.contract?.status !== "approved") {
      throw new UsageError(
        `Task ${task.id} has no approved contract. Call task_contract first; if it needs Chief's approval, end your turn and wait.`,
      );
    }
    const firstAcceptedReport = !tasks.some(
      (entry) => entry.botId === task.botId && entry.id !== task.id && entry.report !== null && entry.status !== "canceled",
    );
    const report: TaskReport = {
      summary: input.summary.trim(),
      criteria: (input.criteria ?? []).map((entry) => ({
        criterion: entry.criterion.trim(),
        evidence: entry.evidence.trim(),
        passed: entry.passed !== false,
      })),
      artifacts: (input.artifacts ?? []).map((entry) => entry.trim()).filter(Boolean),
      notVerified: (input.notVerified ?? "").trim(),
      question: (input.question ?? "").trim(),
      serviceCard: firstAcceptedReport ? "memory/service-card.md" : "",
      at: new Date().toISOString(),
    };
    let next: Task = {
      ...task,
      report,
      updatedAt: report.at,
      question: report.question || null,
      needsUser: false,
    };
    if (input.status === "completed") {
      // Verification needs the turn outcome and timeline, so the turn-after hook finishes it.
      next = { ...next, status: "working", note: "Reported complete; checking" };
    } else {
      const status: TaskStatus =
        input.status === "input-required" ? "input-required" : input.status === "blocked" ? "blocked" : "failed";
      next = transition(next, status, report.summary, new Date());
      if (status === "input-required") {
        // The worker is waiting on a decision; the owner must see it until Chief answers.
        next = { ...next, needsUser: true, question: report.question || report.summary };
        const question = next.question;
        if (question) notifier?.({ taskId: task.id, question, agentId: task.chiefAgentId });
      }
      if (shouldWake(status)) {
        wakeChief(
          paseo,
          task.chiefAgentId,
          `${task.id} (${task.botName}) is ${status}: ${report.summary}${report.question ? ` Question: ${report.question}` : ""}`,
        );
      }
    }
    writeTasks(saveTask(tasks, next));
    logEvent({ event: "task.report", botId: task.botId, ok: true, taskId: task.id, status: next.status });
    return next;
  });
}

// ---- objective signals

const denied = new Map<string, number>();

export function notePermissionDenied(agentId: string): void {
  denied.set(agentId, (denied.get(agentId) ?? 0) + 1);
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`);
}

function inScope(path: string, task: Task): boolean {
  const scope = (task.contract?.scope ?? []).map((entry) =>
    isAbsolute(entry) ? relativePath(task.botId, entry) : entry,
  );
  if (scope.length === 0) return true;
  const artifacts = (task.report?.artifacts ?? []).map((artifact) =>
    isAbsolute(artifact) ? relativePath(task.botId, artifact) : artifact,
  );
  if (artifacts.some((artifact) => artifact === path || path.endsWith(`/${artifact}`))) return true;
  return scope.some((entry) => {
    const clean = entry.replace(/^\.\//, "");
    if (clean.endsWith("/")) return path.startsWith(clean);
    if (clean.includes("*")) return globToRegExp(clean).test(path);
    return path === clean || path.startsWith(`${clean}/`);
  });
}

function relativePath(botId: string, filePath: string): string {
  if (!isAbsolute(filePath)) return filePath.replaceAll("\\", "/").replace(/^\.\//, "");
  // On macOS /tmp is a symlink to /private/tmp; the agent reports the resolved path.
  const roots = [workDir(botId)];
  try {
    roots.push(realpathSync(roots[0]));
  } catch {
    // The workspace folder may not exist yet.
  }
  for (const root of roots) {
    const rel = relative(root, filePath).replaceAll("\\", "/");
    if (rel && !rel.startsWith("..")) return rel;
  }
  return relative(roots[0], filePath).replaceAll("\\", "/");
}

const IGNORED_PREFIXES = ["memory/", ".paseo-bot/", ".claude/", ".agents/", ".opencode/"];

export async function collectSignals(
  paseo: PaseoApi | null,
  task: Task,
  outcome: string,
): Promise<TaskSignals> {
  const outOfScope = new Set<string>();
  let failed = 0;
  let timedOut = /time-?out/i.test(outcome);
  if (paseo && task.workerAgentId) {
    try {
      const page = await paseo.agents.ref(task.workerAgentId).timeline.refetch({ direction: "tail", limit: 300 });
      const since = task.startedAt ?? task.createdAt;
      for (const entry of page.entries) {
        if (entry.timestamp < since) continue;
        if (entry.item.type === "tool_call") {
          if (entry.item.status === "failed" && !harnessBlocked(entry.item.error)) failed += 1;
          const detail = entry.item.detail;
          const filePath = detail.type === "edit" || detail.type === "write" ? detail.filePath : null;
          if (filePath) {
            const path = relativePath(task.botId, filePath);
            if (
              !IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix)) &&
              path !== "MEMORY.md" &&
              !inScope(path, task)
            ) {
              outOfScope.add(path);
            }
          }
        }
        if (entry.item.type === "error" && /time-?out/i.test(entry.item.message)) timedOut = true;
      }
    } catch (error) {
      logEvent({ event: "task.signals", botId: task.botId, ok: false, taskId: task.id, error: errorMessage(error) });
    }
  }
  const missing = (task.report?.artifacts ?? []).filter((artifact) => {
    const path = isAbsolute(artifact) ? artifact : join(workDir(task.botId), artifact);
    return !existsSync(path);
  });
  const deniedCount = task.workerAgentId ? (denied.get(task.workerAgentId) ?? 0) : 0;
  return buildSignals({
    agentOutcome: outcome,
    failedTools: failed,
    deniedPermissions: deniedCount,
    timedOut,
    outOfScopeFiles: [...outOfScope],
    missingArtifacts: missing,
  });
}

export async function finishWorkerTurn(
  paseo: PaseoApi | null,
  agentId: string,
  outcome: "completed" | "failed" | "canceled",
): Promise<void> {
  const task = readTasks().find((entry) => entry.workerAgentId === agentId);
  if (!task) return;
  if (task.status === "completed" || task.status === "canceled" || task.status === "failed") return;
  let current = task;
  if (!task.report) {
    // The worker may have written the report in its last message instead of calling the tool.
    if (paseo) {
      try {
        const page = await paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
        const text = page.entries
          .filter((entry) => entry.item.type === "assistant_message")
          .map((entry) => (entry.item as { text: string }).text)
          .join("\n");
        const parsed = parseTaskReport(text);
        if (parsed) {
          current = await recordReport(paseo, agentId, {
            status: parsed.status === "completed" ? "completed" : parsed.status,
            summary: parsed.summary,
            criteria: parsed.criteria,
            artifacts: parsed.artifacts,
            notVerified: parsed.notVerified,
            question: parsed.question,
          });
        }
      } catch (error) {
        logEvent({ event: "task.report.parse", botId: task.botId, ok: false, taskId: task.id, error: errorMessage(error) });
      }
    }
  }
  if (!current.report) {
    if (outcome === "failed" || outcome === "canceled") {
      const to = outcome === "canceled" ? "stalled" : "failed";
      let applied = false;
      await updateTask(current.id, (latest) => {
        // The task may have been canceled, reported or moved on while the timeline was read.
        if (isTerminal(latest.status) || latest.status === "failed" || latest.report) return latest;
        applied = true;
        return transition(latest, to, outcome === "canceled" ? "The worker turn was stopped" : "The worker turn failed");
      });
      if (!applied) return;
      wakeChief(
        paseo,
        current.chiefAgentId,
        `${current.id} (${current.botName}) is ${to}: ${outcome === "canceled" ? "the worker was stopped" : "the turn failed"} before reporting.`,
      );
    }
    return;
  }
  if (current.report && current.verification.state === "none" && current.status === "working") {
    const signals = await collectSignals(paseo, current, outcome);
    await beginVerification(paseo, current.id, signals);
  }
}

/** A verifier or reviewer that ends its turn without reporting gets a failed state, not silence. */
export async function finishTaskChatTurn(
  paseo: PaseoApi | null,
  agentId: string,
  role: "verify" | "review",
  outcome: "completed" | "failed" | "canceled",
): Promise<void> {
  const task = readTasks().find((entry) =>
    role === "verify" ? entry.verifyAgentId === agentId : entry.reviewAgentId === agentId,
  );
  if (!task || task.verification.state !== "running" || isTerminal(task.status)) return;
  if (role === "verify" && task.reviewAgentId) return;
  const label = role === "verify" ? "Verifier" : "Reviewer";
  const failed = await updateTask(task.id, (current) =>
    transition(
      { ...current, verification: { ...current.verification, state: "failed", note: `${label} did not report` } },
      "failed",
      `${label} ended its turn without reporting (${outcome})`,
    ),
  );
  wakeChief(paseo, failed.chiefAgentId, `${task.id} (${task.botName}) is failed: ${label} ended without a verdict.`);
}

export async function beginVerification(paseo: PaseoApi | null, taskId: string, signals: TaskSignals): Promise<void> {
  const fresh = getTask(taskId);
  if (isTerminal(fresh.status)) return;
  const tier = verificationTier(fresh, signals);
  const withSignals = await updateTask(taskId, (current) =>
    isTerminal(current.status)
      ? current
      : {
          ...current,
          signals,
          verification: { ...current.verification, tier, state: "none", note: "" },
          updatedAt: new Date().toISOString(),
        },
  );
  if (isTerminal(withSignals.status)) return;
  if (tier === "low") {
    await completeTask(paseo, taskId, "Low risk; report trusted with clean signals");
    return;
  }
  const task = getTask(taskId);
  const bot = getBot(task.botId);
  const prompt = verificationBrief(task, signals);
  try {
    const agentId = await createChat(paseo, bot.id, {
      prompt,
      title: `Verify ${task.id} · ${task.objective}`,
      task: { id: task.id, role: "verify" },
    });
    const running = await updateTask(taskId, (current) => ({
      ...current,
      verifyAgentId: agentId,
      ...(isTerminal(current.status)
        ? {}
        : {
            verification: { tier, state: "running" as const, note: `Rerunning checks in a fresh ${bot.name} chat`, evidence: [] },
            note: "Verifying with a fresh chat",
          }),
      updatedAt: new Date().toISOString(),
    }));
    // Canceled while the chat was being created.
    if (isTerminal(running.status)) await stopChat(paseo, running, agentId);
    logEvent({ event: "task.verify.start", botId: bot.id, ok: true, taskId, agentId, tier });
  } catch (error) {
    if (isTerminal(getTask(taskId).status)) return;
    const failed = transition(getTask(taskId), "blocked", `Could not start verification: ${errorMessage(error)}`);
    writeTasks(saveTask(readTasks(), failed));
    wakeChief(paseo, failed.chiefAgentId, `${taskId} could not start verification: ${errorMessage(error)}`);
  }
}

function verificationBrief(task: Task, signals: TaskSignals): string {
  const checks = task.contract?.criteria.flatMap((entry) => entry.checks.map((check) => `- [${criterionText(task, entry)}] ${check}`)) ?? [];
  return [
    `# Verify ${task.id} · ${task.objective}`,
    "",
    "Rerun these checks exactly as declared in the contract, under this bot's approval mode:",
    ...checks,
    "",
    task.report ? `Worker's result: ${task.report.summary}` : "",
    signals.warnings.length > 0 ? `Plugin warnings to confirm or clear: ${signals.warnings.join("; ")}` : "",
    "",
    "Call task_verify when done.",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function recordVerification(
  paseo: PaseoApi | null,
  agentId: string,
  input: { pass: boolean; evidence: string[] },
): Promise<Task> {
  const task = readTasks().find((entry) => entry.verifyAgentId === agentId);
  if (!task) throw new UsageError("This chat is not a verification chat");
  if (isTerminal(task.status)) throw new UsageError(`Task ${task.id} is already ${task.status}`);
  const evidence = input.evidence.map((entry) => entry.trim()).filter(Boolean);
  if (!input.pass) {
    const failed = await updateTask(task.id, (current) =>
      transition(
        {
          ...current,
          verification: {
            ...current.verification,
            state: "failed",
            evidence,
            note: "Checks failed in a fresh chat",
          },
        },
        "failed",
        `Verification failed: ${evidence.join("; ") || "no evidence"}`,
      ),
    );
    wakeChief(paseo, failed.chiefAgentId, `${task.id} (${task.botName}) failed verification: ${evidence.join("; ") || "no evidence"}`);
    return failed;
  }
  const passed = await updateTask(task.id, (current) => ({
    ...current,
    verification: {
      ...current.verification,
      state: "passed",
      evidence,
      note: "Checks passed in a fresh chat",
    },
    updatedAt: new Date().toISOString(),
  }));
  if (passed.verification.tier === "high") {
    await startReview(paseo, passed);
    return getTask(passed.id);
  }
  await completeTask(paseo, passed.id, "Checks passed in a fresh chat");
  return getTask(passed.id);
}

async function startReview(paseo: PaseoApi | null, task: Task): Promise<void> {
  const bot = getBot(task.botId);
  const prompt = [
    `# Review ${task.id} · ${task.objective}`,
    "",
    "Contract:",
    ...(task.contract?.criteria.flatMap((entry) => [`- ${criterionText(task, entry)}`, ...entry.checks.map((check) => `  check: ${check}`)]) ?? []),
    `Scope: ${task.contract?.scope.join(", ") || "not declared"}`,
    "",
    `Worker's result: ${task.report?.summary ?? ""}`,
    `Evidence: ${(task.report?.criteria ?? []).map((entry) => `${entry.criterion}: ${entry.evidence}`).join(" | ")}`,
    `Not verified / risks: ${task.report?.notVerified || "none"}`,
    `Verifier: ${task.verification.evidence.join(" | ")}`,
    "",
    "Call task_review with your verdict.",
  ].join("\n");
  try {
    const agentId = await createChat(paseo, bot.id, {
      prompt,
      title: `Review ${task.id} · ${task.objective}`,
      task: { id: task.id, role: "review" },
    });
    const next = await updateTask(task.id, (current) => ({
      ...current,
      reviewAgentId: agentId,
      ...(isTerminal(current.status)
        ? {}
        : { verification: { ...current.verification, state: "running" as const, note: `Fresh review by ${bot.name}` } }),
      updatedAt: new Date().toISOString(),
    }));
    if (isTerminal(next.status)) await stopChat(paseo, next, agentId);
  } catch (error) {
    if (isTerminal(getTask(task.id).status)) return;
    const blocked = transition(getTask(task.id), "blocked", `Could not start review: ${errorMessage(error)}`);
    writeTasks(saveTask(readTasks(), blocked));
    wakeChief(paseo, blocked.chiefAgentId, `${task.id} could not start its review: ${errorMessage(error)}`);
  }
}

export async function recordReview(
  paseo: PaseoApi | null,
  agentId: string,
  input: { pass: boolean; risks: string[]; note: string },
): Promise<Task> {
  const task = readTasks().find((entry) => entry.reviewAgentId === agentId);
  if (!task) throw new UsageError("This chat is not a review chat");
  if (isTerminal(task.status)) throw new UsageError(`Task ${task.id} is already ${task.status}`);
  const evidence = [input.note.trim(), ...input.risks.map((risk) => risk.trim())].filter(Boolean);
  if (!input.pass) {
    const failed = await updateTask(task.id, (current) =>
      transition(
        {
          ...current,
          verification: { ...current.verification, state: "failed", evidence, note: input.note },
        },
        "failed",
        `Review failed: ${input.note || "see evidence"}`,
      ),
    );
    wakeChief(paseo, failed.chiefAgentId, `${task.id} (${task.botName}) failed review: ${input.note}`);
    return failed;
  }
  await updateTask(task.id, (current) => ({
    ...current,
    verification: { ...current.verification, state: "passed", evidence, note: input.note },
    updatedAt: new Date().toISOString(),
  }));
  await completeTask(paseo, task.id, "Review passed");
  return getTask(task.id);
}

async function completeTask(paseo: PaseoApi | null, taskId: string, note: string): Promise<void> {
  const task = readTasks().find((entry) => entry.id === taskId);
  if (!task) return;
  let applied = false;
  await updateTask(taskId, (current) => {
    if (isTerminal(current.status)) return current;
    applied = true;
    return transition(
      {
        ...current,
        needsUser: false,
        verification: { ...current.verification, state: "passed", note: note || current.verification.note },
      },
      "completed",
      note,
    );
  });
  if (!applied) return;
  logEvent({ event: "task.complete", botId: task.botId, ok: true, taskId, tier: task.verification.tier });
  wakeChief(
    paseo,
    task.chiefAgentId,
    `${taskId} (${task.botName}) completed: ${task.report?.summary ?? note}. Verified: ${task.verification.tier}; ${
      task.verification.evidence.join("; ") || note
    }. Risks: ${task.report?.notVerified || "none"}.`,
  );
  await startReadyTasks(paseo);
}

// ---- Chief actions

export async function answerWorker(
  paseo: PaseoApi | null,
  taskId: string,
  answer: string,
): Promise<Task> {
  const task = getTask(taskId);
  if (!task.workerAgentId) throw new UsageError("This task has no worker chat yet");
  await sendToAgent(paseo, task.workerAgentId, `[Chief] ${answer.trim()}`);
  return updateTask(taskId, (current) => ({
    ...current,
    status: current.status === "input-required" ? "working" : current.status,
    needsUser: false,
    question: null,
    note: "Chief answered the worker",
    updatedAt: new Date().toISOString(),
    history: [...current.history, { at: new Date().toISOString(), from: current.status, to: current.status === "input-required" ? "working" : current.status, note: "Chief answered the worker" }],
  }));
}

export async function askUser(
  taskId: string,
  question: string,
  notify: (input: { title: string; body: string; key: string; agentId: string }) => Promise<void>,
): Promise<Task> {
  const task = await updateTask(taskId, (current) => ({
    ...current,
    needsUser: true,
    question: question.trim(),
    updatedAt: new Date().toISOString(),
  }));
  await notify({
    title: "Chief: needs your answer",
    body: `${task.id}: ${question.trim()}`,
    key: `task-ask-${task.id}-${Date.now()}`,
    agentId: task.chiefAgentId,
  });
  return task;
}

export async function decideContract(
  paseo: PaseoApi | null,
  taskId: string,
  decision: "approve" | "reject",
  note: string,
): Promise<Task> {
  const task = getTask(taskId);
  if (!task.contract) throw new UsageError("This task has no contract");
  if (!task.workerAgentId) throw new UsageError("This task has no worker chat");
  const approved = decision === "approve";
  const message = approved
    ? `[Chief] Contract approved.${note.trim() ? ` ${note.trim()}` : ""} Continue the task, then call task_report.`
    : `[Chief] Contract rejected: ${note.trim() || "revise it"}. Call task_contract again with the fix, then continue.`;
  await sendToAgent(paseo, task.workerAgentId, message);
  return updateTask(taskId, (current) => ({
    ...current,
    contract: current.contract ? { ...current.contract, status: approved ? "approved" : "rejected" } : null,
    status: "working",
    note: approved ? "Chief approved the contract" : "Chief rejected the contract",
    updatedAt: new Date().toISOString(),
    history: [...current.history, { at: new Date().toISOString(), from: current.status, to: "working", note: approved ? "Chief approved the contract" : "Chief rejected the contract" }],
  }));
}

export async function reopenTask(
  paseo: PaseoApi | null,
  taskId: string,
  evidence: string,
): Promise<Task> {
  const task = getTask(taskId);
  if (!canReopen(task.reworkCount)) throw new UsageError("This task was already reopened twice; ask the owner");
  if (!task.workerAgentId) throw new UsageError("This task has no worker chat");
  const reason = evidence.trim() || "Reopened by Chief";
  let sent = false;
  try {
    await sendToAgent(
      paseo,
      task.workerAgentId,
      `[Chief] Reopened ${taskId}: ${reason}\nFix it, record the lesson in your memory, call task_report again, then end your turn.`,
    );
    sent = true;
  } catch (error) {
    logEvent({ event: "task.reopen.send", botId: task.botId, ok: false, taskId, error: errorMessage(error) });
  }
  let workerAgentId = task.workerAgentId;
  if (!sent) {
    const bot = getBot(task.botId);
    workerAgentId = await createChat(paseo, bot.id, {
      prompt: `[Chief] Continue ${taskId} · ${task.objective}\n\nReopened: ${reason}\nFix it, record the lesson in your memory, call task_report again, then end your turn.`,
      title: `${task.id} · ${task.objective}`,
      task: { id: task.id, role: "worker" },
    });
  }
  return updateTask(taskId, (current) => {
    const pastChatIds = [...(current.pastChatIds ?? []), current.verifyAgentId, current.reviewAgentId].filter(
      (id): id is string => Boolean(id),
    );
    const next = transition(
      { ...current, workerAgentId, verifyAgentId: null, reviewAgentId: null, pastChatIds, reworkCount: current.reworkCount + 1, report: null, signals: null, verification: { ...current.verification, state: "none", note: "" } },
      "working",
      reason,
    );
    return { ...next, question: null, needsUser: false };
  });
}

async function stopChat(paseo: PaseoApi | null, task: Task, agentId: string): Promise<void> {
  try {
    await paseo?.agents.ref(agentId).reload();
  } catch (error) {
    logEvent({ event: "task.cancel", botId: task.botId, ok: false, taskId: task.id, agentId, error: errorMessage(error) });
  }
}

export async function cancelTask(paseo: PaseoApi | null, taskId: string): Promise<Task> {
  // Mark it canceled before stopping the chats, so their turn hooks see a finished task.
  const canceled = await updateTask(taskId, (current) => {
    if (isTerminal(current.status)) throw new UsageError(`${taskId} is already ${current.status}`);
    return { ...transition(current, "canceled", "Canceled by the owner", new Date()), needsUser: false };
  });
  const checker = canceled.verification.state === "running" ? (canceled.reviewAgentId ?? canceled.verifyAgentId) : null;
  for (const agentId of [canceled.workerAgentId, checker]) {
    if (agentId) await stopChat(paseo, canceled, agentId);
  }
  return canceled;
}

/**
 * Deletes a finished task for the owner: it is hidden from the panel, the pill and task_list but
 * stays in the ledger file, and the worker, verify and review chats the plugin opened for it are
 * archived.
 */
export async function archiveTask(
  paseo: PaseoApi | null,
  taskId: string,
): Promise<{ taskId: string; archivedChats: number; failedChats: string[] }> {
  const task = getTask(taskId);
  if (task.archivedAt) return { taskId, archivedChats: 0, failedChats: [] };
  if (!isTerminal(task.status)) {
    throw new UsageError(`${taskId} is ${task.status}; only a completed or canceled task can be deleted. Cancel it first.`);
  }
  const chats = [...new Set([task.workerAgentId, task.verifyAgentId, task.reviewAgentId, ...(task.pastChatIds ?? [])].filter((id): id is string => Boolean(id)))];
  const failedChats: string[] = [];
  for (const agentId of chats) {
    try {
      if (paseo) await paseo.agents.ref(agentId).archive();
      else await paseoCli(["archive", agentId]);
    } catch (error) {
      failedChats.push(agentId);
      logEvent({ event: "task.archive-chat", botId: task.botId, ok: false, taskId, agentId, error: errorMessage(error) });
    }
  }
  await updateTask(taskId, (current) => ({ ...current, archivedAt: new Date().toISOString() }));
  logEvent({ event: "task.archive", botId: task.botId, ok: true, taskId, archivedChats: chats.length - failedChats.length });
  return { taskId, archivedChats: chats.length - failedChats.length, failedChats };
}

// ---- stall detection and overview

export async function reconcileTasks(paseo: PaseoApi | null): Promise<void> {
  const tasks = readTasks();
  for (const task of tasks) {
    if (task.status !== "working") continue;
    const agentId = task.verification.state === "running" ? (task.reviewAgentId ?? task.verifyAgentId) : task.workerAgentId;
    if (!agentId) continue;
    const agent = await agentState(paseo, agentId);
    const reason = stallReason(task, agent);
    if (!reason) continue;
    let applied = false;
    const stalled = await updateTask(task.id, (current) => {
      if (current.status !== "working") return current;
      applied = true;
      return transition(current, "stalled", reason);
    });
    if (!applied) continue;
    wakeChief(paseo, stalled.chiefAgentId, `${task.id} (${task.botName}) is stalled: ${reason}`);
  }
  await startReadyTasks(paseo);
}

async function agentState(paseo: PaseoApi | null, agentId: string): Promise<AgentState | null> {
  if (paseo) {
    try {
      const handle = paseo.agents.ref(agentId);
      const fresh = await handle.refresh();
      if (!fresh) return null;
      return {
        status: (handle.status ?? "closed") as AgentState["status"],
        archived: Boolean(handle.archivedAt),
        lastActivityAt: fresh.agent.updatedAt ?? null,
      };
    } catch {
      return null;
    }
  }
  try {
    const info = (await paseoCli(["inspect", agentId])) as Record<string, unknown>;
    const status = String(info.Status ?? "closed");
    return {
      status: (["initializing", "idle", "running", "error", "closed"].includes(status) ? status : "closed") as AgentState["status"],
      archived: Boolean(info.Archived),
      lastActivityAt: typeof info.UpdatedAt === "string" ? info.UpdatedAt : null,
    };
  } catch {
    return null;
  }
}

export function overviewFor(paseo: PaseoApi | null): Promise<{ tasks: Task[]; chats: ChiefChat[] }> {
  return (async () => {
    const tasks = visibleTasks(readTasks());
    const chats: ChiefChat[] = [];
    if (paseo) {
      try {
        const list = await listChats(paseo, CHIEF_ID);
        for (const chat of list) {
          const own = tasks.filter((task) => task.chiefAgentId === chat.agentId);
          const summary = summarizeTasks(own);
          chats.push({
            agentId: chat.agentId,
            workspaceId: chat.workspaceId,
            total: summary.total,
            active: summary.active,
            needsAnswer: summary.needsAnswer,
          });
        }
      } catch (error) {
        logEvent({ event: "task.overview", botId: CHIEF_ID, ok: false, error: errorMessage(error) });
      }
    }
    return { tasks: tasks.slice(-300), chats };
  })();
}

export interface ChiefBotRow {
  id: string;
  name: string;
  busy: boolean;
  taskId: string | null;
  serviceCard: string;
  firstSoulLine: string;
}

export function chiefBotRows(): ChiefBotRow[] {
  const tasks = readTasks();
  return listBots()
    .filter((bot) => bot.id !== CHIEF_ID && !bot.archivedAt)
    .map((bot) => {
      const current = tasks.find((task) =>
        ["working", "input-required", "blocked", "stalled"].includes(task.status) && task.botId === bot.id,
      );
      const card = readServiceCard(bot.id);
      const memory = readMemory(bot.id);
      const soul = bot.soul.split("\n").map((line) => line.trim()).find(Boolean) ?? memory.content.split("\n").map((line) => line.trim()).find((line) => line && !line.startsWith("#")) ?? "";
      return {
        id: bot.id,
        name: bot.name,
        busy: Boolean(current),
        taskId: current?.id ?? null,
        serviceCard: card.exists ? card.content.trim() : "",
        firstSoulLine: soul,
      };
    });
}

export function botIsBusy(botId: string): boolean {
  return botBusy(readTasks(), botId);
}

/** Kept for tests and tools that need the risk order. */
export { RISK_RANK, groupOf };
