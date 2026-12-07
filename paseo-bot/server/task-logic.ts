import type {
  Task,
  TaskContract,
  TaskReport,
  TaskRisk,
  TaskSignals,
  TaskStatus,
} from "../shared/contracts";

export const RISK_RANK: Record<TaskRisk, number> = { low: 0, medium: 1, high: 2 };

export const STALL_MS = 30 * 60_000;

/** Every state a task can have. */
export const TASK_STATUSES: readonly TaskStatus[] = [
  "queued",
  "working",
  "input-required",
  "blocked",
  "failed",
  "stalled",
  "completed",
  "canceled",
];

/** Chief is woken only for these events; queued, working and canceled are silent. */
export function shouldWake(status: TaskStatus): boolean {
  return status === "input-required" || status === "blocked" || status === "failed" || status === "stalled" || status === "completed";
}

/** Chief returns a task to the worker at most twice, then asks the owner. */
export function canReopen(reworkCount: number): boolean {
  return reworkCount < 2;
}

/** One wake per window: the first event goes now, later events wait for the window to end. */
export function planWake(lastSentAt: number, now: number, windowMs: number): { sendNow: boolean; delayMs: number } {
  const elapsed = now - lastSentAt;
  if (lastSentAt === 0 || elapsed >= windowMs) return { sendNow: true, delayMs: 0 };
  return { sendNow: false, delayMs: Math.max(1000, windowMs - elapsed) };
}

/** Turns raw objective observations into the warnings attached to a report. */
export function buildSignals(input: {
  agentOutcome: string;
  failedTools: number;
  deniedPermissions: number;
  timedOut: boolean;
  outOfScopeFiles: string[];
  missingArtifacts: string[];
}): TaskSignals {
  const warnings: string[] = [];
  if (input.agentOutcome !== "completed") warnings.push(`Agent turn ${input.agentOutcome}`);
  if (input.failedTools > 0) {
    warnings.push(`${input.failedTools} failed tool call${input.failedTools === 1 ? "" : "s"}`);
  }
  if (input.deniedPermissions > 0) {
    warnings.push(`${input.deniedPermissions} denied permission${input.deniedPermissions === 1 ? "" : "s"}`);
  }
  if (input.timedOut) warnings.push("A command timed out");
  if (input.outOfScopeFiles.length > 0) {
    warnings.push(`Files outside the declared scope: ${input.outOfScopeFiles.slice(0, 5).join(", ")}`);
  }
  if (input.missingArtifacts.length > 0) {
    warnings.push(`Declared artifacts are missing: ${input.missingArtifacts.join(", ")}`);
  }
  return { ...input, warnings };
}

/** Terminal or waiting states that keep a bot busy with one task. */
const OCCUPIES_BOT = new Set<TaskStatus>(["working", "input-required", "blocked", "stalled"]);

export const groupOf = (status: TaskStatus): "attention" | "active" | "done" => {
  if (status === "input-required" || status === "blocked" || status === "failed" || status === "stalled") {
    return "attention";
  }
  if (status === "queued" || status === "working") return "active";
  return "done";
};

export const isTerminal = (status: TaskStatus): boolean =>
  status === "completed" || status === "canceled";

export function nextTaskId(ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    const match = /^T-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `T-${max + 1}`;
}

/** Case, punctuation and spacing should not stop a declared check from covering its criterion. */
export function normalizeCriterion(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function covers(task: Task, contract: TaskContract): boolean {
  const declared = contract.criteria.map((entry) => ({
    entry,
    text: normalizeCriterion(entry.criterion),
    tokens: new Set(normalizeCriterion(entry.criterion).split(" ").filter((word) => word.length > 2)),
  }));
  return task.criteria.every((criterion) => {
    const key = normalizeCriterion(criterion);
    const tokens = new Set(key.split(" ").filter((word) => word.length > 2));
    return declared.some(({ entry, text, tokens: other }) => {
      if (!entry.checks.some((check) => check.trim().length > 0)) return false;
      if (text === key || text.includes(key) || key.includes(text)) return true;
      // A worker may rephrase a criterion; require most of its meaningful words.
      let common = 0;
      for (const token of tokens) if (other.has(token)) common += 1;
      return tokens.size > 0 && common / tokens.size >= 0.6;
    });
  });
}

/** The plugin approves a contract only when every criterion has a check and no risky action is declared. */
export function contractAutoApproves(task: Task, contract: TaskContract): boolean {
  return (
    contract.plan.trim().length > 0 &&
    covers(task, contract) &&
    contract.riskyActions.every((action) => action.trim().length === 0) &&
    RISK_RANK[contract.risk] >= RISK_RANK[task.risk]
  );
}

/** A worker may raise the risk level but never lower it. */
export function effectiveRisk(task: Task, asked: TaskRisk): TaskRisk {
  return RISK_RANK[asked] >= RISK_RANK[task.risk] ? asked : task.risk;
}

/** Low risk is trusted only when the plugin signals are clean; warnings use the medium verification path. */
export function verificationTier(task: Task, signals: TaskSignals): TaskRisk {
  const tier: TaskRisk = task.report?.notVerified ? "high" : task.risk;
  return tier === "low" && signals.warnings.length > 0 ? "medium" : tier;
}

export function summarizeTasks(tasks: readonly Task[]) {
  return {
    total: tasks.length,
    active: tasks.filter((task) => task.status === "queued" || task.status === "working").length,
    needsAnswer: tasks.filter((task) => task.needsUser).length,
    needsAttention: tasks.filter((task) => groupOf(task.status) === "attention").length,
  };
}

export function groups(tasks: readonly Task[]) {
  return {
    attention: tasks.filter((task) => groupOf(task.status) === "attention"),
    active: tasks.filter((task) => groupOf(task.status) === "active"),
    done: tasks.filter((task) => groupOf(task.status) === "done"),
  };
}

export interface AgentState {
  status: "initializing" | "idle" | "running" | "error" | "closed";
  archived: boolean;
  lastActivityAt: string | null;
}

/** A working task is stalled when its worker agent errored, closed, or went quiet for 30 minutes. */
export function stallReason(task: Task, agent: AgentState | null, now = new Date()): string | null {
  if (task.status !== "working") return null;
  if (!agent || agent.archived || agent.status === "closed") return "The worker chat was closed";
  if (agent.status === "error") return "The worker chat failed";
  const last = agent.lastActivityAt ? Date.parse(agent.lastActivityAt) : NaN;
  if (!Number.isNaN(last) && now.getTime() - last > STALL_MS) return "No activity for 30 minutes";
  return null;
}

/** Dependencies are satisfied when every task they name has completed. */
export function dependenciesReady(task: Task, byId: ReadonlyMap<string, Task>): boolean {
  return task.dependsOn.every((id) => byId.get(id)?.status === "completed");
}

export function botBusy(tasks: readonly Task[], botId: string, exceptTaskId?: string): boolean {
  return tasks.some(
    (task) => task.botId === botId && task.id !== exceptTaskId && OCCUPIES_BOT.has(task.status),
  );
}

/** Queued tasks that can start now: dependencies done and the bot free. */
export function startableTasks(tasks: readonly Task[]): Task[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const started: Task[] = [];
  const busy = new Set<string>();
  for (const task of tasks) {
    if (task.status === "queued" && dependenciesReady(task, byId) && !botBusy(tasks, task.botId, task.id) && !busy.has(task.botId)) {
      started.push(task);
      busy.add(task.botId);
    }
  }
  return started;
}

/** Writes the ledger transition and records it in history. */
export function transition(task: Task, to: TaskStatus, note: string, now = new Date()): Task {
  const at = now.toISOString();
  return {
    ...task,
    status: to,
    note: note || task.note,
    updatedAt: at,
    endedAt: isTerminal(to) ? at : to === "working" ? null : task.endedAt,
    history: [...task.history, { at, from: task.status, to, note }],
  };
}

export interface ParsedReport {
  status: "completed" | "input-required" | "blocked" | "failed";
  summary: string;
  criteria: TaskReport["criteria"];
  artifacts: string[];
  notVerified: string;
  question: string;
}

/** Parse a report a worker wrote as a fenced JSON block when it did not call task_report. */
export function parseTaskReport(text: string): ParsedReport | null {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/gi)].reverse();
  for (const block of blocks) {
    try {
      const value = JSON.parse(block[1]) as Record<string, unknown>;
      if (typeof value.status !== "string" || typeof value.summary !== "string") continue;
      const status = normalizeStatus(value.status);
      if (!status || !["completed", "blocked", "failed", "input-required"].includes(status)) continue;
      const criteria = Array.isArray(value.criteria)
        ? value.criteria.flatMap((entry) => {
            if (!entry || typeof entry !== "object") return [];
            const item = entry as Record<string, unknown>;
            if (typeof item.criterion !== "string" || typeof item.evidence !== "string") return [];
            return [{ criterion: item.criterion, evidence: item.evidence, passed: item.passed !== false }];
          })
        : [];
      const artifacts = Array.isArray(value.artifacts)
        ? value.artifacts.filter((entry): entry is string => typeof entry === "string")
        : [];
      return {
        status: status as ParsedReport["status"],
        summary: value.summary,
        criteria,
        artifacts,
        notVerified: typeof value.notVerified === "string" ? value.notVerified : "",
        question: typeof value.question === "string" ? value.question : "",
      };
    } catch {
      // Try the next block.
    }
  }
  return null;
}

function normalizeStatus(value: string): TaskStatus | null {
  const text = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
  const aliases: Record<string, TaskStatus> = {
    done: "completed",
    complete: "completed",
    completed: "completed",
    "input-required": "input-required",
    "needs-answer": "input-required",
    blocked: "blocked",
    failed: "failed",
    error: "failed",
  };
  return aliases[text] ?? null;
}
