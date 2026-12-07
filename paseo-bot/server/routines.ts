import type { PaseoApi } from "@getpaseo/client";
import { randomUUID } from "node:crypto";
import {
  NEEDS_ANSWER_MARKER,
  type Routine,
  type RoutineInput,
  type Run,
  type Schedule,
} from "../shared/contracts";
import { agentBusyViaCli, createChat } from "./chat";
import { UsageError } from "./errors";
import { errorMessage, logError, logEvent } from "./log";
import { describeCron, isValidTimezone, nextCronRun } from "./cron";
import {
  getBot,
  listBots,
  readRoutines,
  readRuns,
  writeRoutines,
  writeRuns,
  type StoredRoutine,
} from "./store";

const MIN_INTERVAL = 1;
const MAX_INTERVAL = 1440;

export function previewSchedule(schedule: Schedule, now = new Date()) {
  try {
    validateSchedule(schedule, now);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), summary: null, nextRunAt: null };
  }
  return { error: null, summary: describeSchedule(schedule), nextRunAt: nextRunAfter(schedule, now) };
}

export function validateSchedule(schedule: Schedule, now = new Date()): void {
  if (schedule.kind === "cron") {
    if (!isValidTimezone(schedule.timezone)) throw new UsageError(`Unknown time zone: ${schedule.timezone}`);
    let next: Date | null;
    try {
      next = nextCronRun(schedule.expr, schedule.timezone, now);
    } catch (error) {
      throw new UsageError(errorMessage(error));
    }
    if (!next) throw new UsageError("Cron never matches");
  } else if (schedule.kind === "interval") {
    if (schedule.minutes < MIN_INTERVAL || schedule.minutes > MAX_INTERVAL) {
      throw new UsageError(`Interval must be ${MIN_INTERVAL} to ${MAX_INTERVAL} minutes`);
    }
  } else if (Number.isNaN(Date.parse(schedule.at))) {
    throw new UsageError("Invalid run-once time");
  } else if (Date.parse(schedule.at) <= now.getTime()) {
    throw new UsageError("The run-once time is in the past");
  }
}

export function nextRunAfter(schedule: Schedule, after: Date): string | null {
  if (schedule.kind === "cron") return nextCronRun(schedule.expr, schedule.timezone, after)?.toISOString() ?? null;
  if (schedule.kind === "interval") return new Date(after.getTime() + schedule.minutes * 60_000).toISOString();
  return new Date(schedule.at) > after ? new Date(schedule.at).toISOString() : null;
}

function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === "interval") return `Every ${schedule.minutes} minutes`;
  if (schedule.kind === "once") return "Once";
  try {
    return `${describeCron(schedule.expr)}, ${schedule.timezone}`;
  } catch {
    return `cron "${schedule.expr}", ${schedule.timezone}`;
  }
}

const publicRoutine = ({ createdAt: _createdAt, ...routine }: StoredRoutine): Routine => ({
  ...routine,
  summary: describeSchedule(routine.schedule),
});

export function listRoutines(botId: string): Routine[] {
  return readRoutines(botId).map(publicRoutine);
}

export function saveRoutine(botId: string, input: RoutineInput): Routine {
  if (!input.name.trim()) throw new UsageError("Routine name is required");
  if (!input.prompt.trim()) throw new UsageError("Routine prompt is required");
  validateSchedule(input.schedule);
  const routines = readRoutines(botId);
  const existing = input.id ? routines.find((r) => r.id === input.id) : undefined;
  const next: StoredRoutine = {
    id: existing?.id ?? randomUUID(),
    name: input.name.trim(),
    prompt: input.prompt,
    schedule: input.schedule,
    paused: existing?.paused ?? false,
    nextRunAt: null,
    lastRunAt: existing?.lastRunAt ?? null,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  if (!next.paused) next.nextRunAt = nextRunAfter(next.schedule, new Date());
  writeRoutines(botId, existing ? routines.map((r) => (r.id === next.id ? next : r)) : [...routines, next]);
  return publicRoutine(next);
}

export function deleteRoutine(botId: string, routineId: string): void {
  writeRoutines(botId, readRoutines(botId).filter((r) => r.id !== routineId));
}

export function setPaused(botId: string, routineId: string, paused: boolean): Routine {
  const routines = readRoutines(botId);
  const routine = routines.find((r) => r.id === routineId);
  if (!routine) throw new UsageError("Routine not found");
  routine.paused = paused;
  routine.nextRunAt = paused ? null : nextRunAfter(routine.schedule, new Date());
  if (!paused && routine.nextRunAt === null) routine.paused = true;
  writeRoutines(botId, routines);
  return publicRoutine(routine);
}

/** After a restore, routines that fell due while archived must not fire at once. */
export function rescheduleAll(botId: string): void {
  const routines = readRoutines(botId);
  for (const r of routines) {
    if (r.paused) continue;
    r.nextRunAt = nextRunAfter(r.schedule, new Date());
    if (r.nextRunAt === null) r.paused = true;
  }
  writeRoutines(botId, routines);
}

export function listRuns(botId: string): Run[] {
  return readRuns(botId);
}

function patchRun(botId: string, runId: string, patch: Partial<Run>): Run | undefined {
  const runs = readRuns(botId);
  const run = runs.find((r) => r.id === runId);
  if (!run) return undefined;
  if (patch.status && patch.status !== run.status) {
    logEvent({
      event: "run.status",
      botId,
      ok: patch.status !== "error",
      runId,
      routineId: run.routineId,
      agentId: patch.agentId ?? run.agentId,
      from: run.status,
      to: patch.status,
      note: patch.note ?? null,
    });
  }
  Object.assign(run, patch);
  writeRuns(botId, runs);
  return run;
}

const ACTIVE = new Set<Run["status"]>(["running", "waiting_permission"]);

/** Updates the status of runs whose chat is still active. */
export async function reconcileRuns(paseo: PaseoApi, botId: string): Promise<void> {
  for (const run of readRuns(botId)) {
    if (!ACTIVE.has(run.status) || !run.agentId) continue;
    try {
      const agent = paseo.agents.ref(run.agentId);
      const fresh = await agent.refresh();
      if (!fresh || agent.archivedAt) {
        patchRun(botId, run.id, { status: "stopped", endedAt: new Date().toISOString(), note: "Chat was archived" });
        continue;
      }
      if ((agent.pendingPermissions?.length ?? 0) > 0) {
        if (run.status !== "waiting_permission") patchRun(botId, run.id, { status: "waiting_permission" });
        continue;
      }
      if (agent.status === "running" || agent.status === "initializing") {
        if (run.status !== "running") patchRun(botId, run.id, { status: "running" });
        continue;
      }
      const endedAt = new Date().toISOString();
      if (agent.status === "error") {
        patchRun(botId, run.id, { status: "error", endedAt, note: agent.lastError ?? "Agent error" });
        continue;
      }
      const result = await agent.waitForFinish(2000).catch(() => null);
      const needsAnswer = result?.lastMessage?.includes(NEEDS_ANSWER_MARKER) ?? false;
      patchRun(botId, run.id, { status: needsAnswer ? "needs_answer" : "done", endedAt });
    } catch (error) {
      patchRun(botId, run.id, {
        status: "error",
        endedAt: new Date().toISOString(),
        note: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

/**
 * Waits up to `timeoutMs` for a run's chat to finish its turn, then refreshes the run. Returns the
 * run, the chat's last message, and whether it is still running.
 */
export async function waitForRun(
  paseo: PaseoApi,
  botId: string,
  runId: string,
  timeoutMs: number,
): Promise<{ run: Run; finished: boolean; lastMessage: string | null }> {
  const find = () => readRuns(botId).find((r) => r.id === runId);
  const run = find();
  if (!run) throw new UsageError(`Run not found: ${runId}`);
  let lastMessage: string | null = null;
  if (run.agentId) {
    const wait = ACTIVE.has(run.status) ? timeoutMs : 2000;
    const result = await paseo.agents.ref(run.agentId).waitForFinish(wait).catch(() => null);
    lastMessage = result?.lastMessage ?? null;
    await reconcileRuns(paseo, botId);
  }
  const fresh = find() ?? run;
  const text = lastMessage && lastMessage.length > 6000 ? `…${lastMessage.slice(-6000)}` : lastMessage;
  return { run: fresh, finished: !ACTIVE.has(fresh.status), lastMessage: text };
}

export async function fireRoutine(paseo: PaseoApi | null, botId: string, routineId: string): Promise<Run> {
  const routine = readRoutines(botId).find((r) => r.id === routineId);
  if (!routine) throw new UsageError("Routine not found");
  if (paseo) await reconcileRuns(paseo, botId);
  const now = new Date().toISOString();
  const base: Run = {
    id: randomUUID(),
    routineId,
    routineName: routine.name,
    startedAt: now,
    endedAt: null,
    status: "running",
    agentId: null,
    note: null,
  };
  const active = readRuns(botId).filter((r) => r.routineId === routineId && ACTIVE.has(r.status));
  let previousActive = active.length > 0;
  if (previousActive && !paseo) {
    // Run statuses are only refreshed with a daemon handle; ask the CLI instead.
    const busy = await Promise.all(active.map((r) => (r.agentId ? agentBusyViaCli(r.agentId) : false)));
    previousActive = busy.some(Boolean);
  }
  // Re-read after the awaits above so edits made meanwhile are not overwritten.
  const latest = readRoutines(botId);
  const current = latest.find((r) => r.id === routineId);
  if (current) {
    current.lastRunAt = now;
    writeRoutines(botId, latest);
  }
  const record = (run: Run) => writeRuns(botId, [run, ...readRuns(botId)]);
  if (previousActive) {
    const run: Run = { ...base, status: "skipped", endedAt: now, note: "Previous run is still working or waiting for permission" };
    record(run);
    logEvent({ event: "run.skip", botId, ok: true, runId: run.id, routineId, note: run.note });
    return run;
  }
  record(base);
  logEvent({ event: "run.start", botId, ok: true, runId: base.id, routineId, routineName: routine.name, via: paseo ? "daemon" : "cli" });
  try {
    const agentId = await createChat(paseo, botId, {
      prompt: routine.prompt,
      title: `${getBot(botId).name} · ${routine.name}`,
      routineRunId: base.id,
    });
    return patchRun(botId, base.id, { agentId }) ?? base;
  } catch (error) {
    const errorId = logError({ event: "run.create-chat", botId, runId: base.id, routineId }, error);
    return (
      patchRun(botId, base.id, {
        status: "error",
        endedAt: new Date().toISOString(),
        note: `${errorMessage(error)} (${errorId})`,
      }) ?? base
    );
  }
}

export async function stopRun(paseo: PaseoApi, botId: string, runId: string): Promise<void> {
  const run = readRuns(botId).find((r) => r.id === runId);
  if (!run) throw new UsageError("Run not found");
  if (!ACTIVE.has(run.status) || !run.agentId) return;
  await paseo.agents.ref(run.agentId).reload();
  patchRun(botId, runId, { status: "stopped", endedAt: new Date().toISOString(), note: "Stopped by user" });
}

let ticking = false;

/** Fires every due routine of every active bot, then refreshes active runs. */
export async function tick(getApi: () => PaseoApi | null): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    for (const bot of listBots()) {
      if (bot.archivedAt) continue;
      const paseo = getApi();
      if (paseo) await reconcileRuns(paseo, bot.id);
      for (const routine of readRoutines(bot.id)) {
        if (routine.paused || !routine.nextRunAt || routine.nextRunAt > new Date().toISOString()) continue;
        // Advance the schedule first so a slow run never fires twice.
        const fresh = readRoutines(bot.id);
        const target = fresh.find((r) => r.id === routine.id);
        if (!target) continue;
        const next = nextRunAfter(target.schedule, new Date());
        target.nextRunAt = next;
        if (next === null) target.paused = true;
        writeRoutines(bot.id, fresh);
        // Re-read the handle: a CLI-started run hands one over through the create hook.
        await fireRoutine(getApi(), bot.id, routine.id);
      }
    }
  } catch (error) {
    logError({ event: "scheduler.tick" }, error);
  } finally {
    ticking = false;
  }
}
