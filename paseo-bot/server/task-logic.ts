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

/** Tasks the owner has not deleted; deleted tasks stay in the ledger file only. */
export const visibleTasks = (tasks: readonly Task[]): Task[] => tasks.filter((task) => !task.archivedAt);

export function nextTaskId(ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    const match = /^T-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `T-${max + 1}`;
}

/** The task's criterion text for a contract entry, resolved by its number; old contracts fall back to their text. */
export function criterionText(task: Task, entry: TaskContract["criteria"][number]): string {
  return (entry.number ? task.criteria[entry.number - 1] : undefined) ?? entry.criterion;
}

/** The plugin approves a contract only when every numbered criterion has a check and no risky action is declared. */
export function contractAutoApproves(task: Task, contract: TaskContract): boolean {
  const covered = new Set<number>();
  for (const entry of contract.criteria) {
    const number = entry.number;
    if (!number || number < 1 || number > task.criteria.length) continue;
    if (entry.checks.some((check) => check.trim().length > 0)) covered.add(number);
  }
  return (
    contract.plan.trim().length > 0 &&
    task.criteria.every((_criterion, index) => covered.has(index + 1)) &&
    contract.riskyActions.every((action) => action.trim().length === 0) &&
    RISK_RANK[contract.risk] >= RISK_RANK[task.risk]
  );
}

/** A worker may raise the risk level but never lower it. */
export function effectiveRisk(task: Task, asked: TaskRisk): TaskRisk {
  return RISK_RANK[asked] >= RISK_RANK[task.risk] ? asked : task.risk;
}

/**
 * The tier follows the task's risk. Low risk is trusted only when the plugin signals are clean;
 * warnings use the medium verification path. "Not verified" goes to Chief and does not raise it.
 */
export function verificationTier(task: Task, signals: TaskSignals): TaskRisk {
  return task.risk === "low" && signals.warnings.length > 0 ? "medium" : task.risk;
}

/**
 * A tool call the agent harness refused before running it, such as Claude Code blocking a
 * standalone `sleep`. Nothing ran, so it is not a failed tool call.
 */
export function harnessBlocked(error: unknown): boolean {
  const text =
    typeof error === "string"
      ? error
      : error && typeof error === "object" && typeof (error as { content?: unknown }).content === "string"
        ? (error as { content: string }).content
        : "";
  return /^\s*<tool_use_error>\s*Blocked:/.test(text);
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
