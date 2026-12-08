import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { PaseoApi } from "@getpaseo/client";
import type { Task } from "../shared/contracts.ts";

// Keep every file this test writes inside a throwaway daemon home.
process.env.PASEO_HOME = mkdtempSync(join(tmpdir(), "paseo-bot-state-test-"));

const { createBotRecord, readServiceCard, ROOT, saveServiceCard, workDir } = await import("./store.ts");
const tasksModule = await import("./tasks.ts");
const { archiveTask, beginVerification, cancelTask, collectSignals, finishWorkerTurn } = tasksModule;
const { readTasks, reconcileTasks, recordReport, recordVerification, reopenTask, stopWakes } = tasksModule;
const { chiefTools } = await import("./task-tools.ts");

after(() => stopWakes());

const bot = createBotRecord({
  name: "Dev",
  soul: "Writes notes.",
  provider: "claude",
  model: "claude-sonnet-5-5",
  modeId: "auto",
  avatar: { kind: "pixel", seed: 1 },
  pinned: false,
});
saveServiceCard(bot.id, "# Service card\n- writes notes\n", readServiceCard(bot.id).revision);

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "T-1",
    chiefAgentId: "chief-chat",
    botId: bot.id,
    botName: "Dev",
    objective: "Write a note",
    why: "The owner asked",
    inputs: [],
    criteria: ["note.txt exists"],
    risk: "high",
    dependsOn: [],
    status: "working",
    contract: {
      plan: "Write the file",
      scope: ["docs/"],
      criteria: [{ number: 1, criterion: "note.txt exists", checks: ["test -f note.txt"] }],
      riskyActions: [],
      risk: "high",
      status: "approved",
      at: "2026-12-06T10:00:00.000Z",
    },
    report: null,
    signals: null,
    verification: { tier: "high", state: "none", note: "", evidence: [] },
    workerAgentId: "worker-1",
    verifyAgentId: null,
    reviewAgentId: null,
    reworkCount: 0,
    needsUser: false,
    question: null,
    note: null,
    createdAt: "2026-12-06T10:00:00.000Z",
    updatedAt: "2026-12-06T10:00:00.000Z",
    startedAt: "2026-12-06T10:00:00.000Z",
    endedAt: null,
    history: [{ at: "2026-12-06T10:00:00.000Z", from: null, to: "working", note: "Started" }],
    ...overrides,
  };
}

const running = { tier: "high", state: "running", note: "", evidence: [] } as const;
const report = {
  summary: "Wrote note.txt",
  criteria: [],
  artifacts: [],
  notVerified: "",
  question: "",
  serviceCard: "",
  at: "2026-12-06T10:10:00.000Z",
};

function ledger(tasks: Task[]): void {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(join(ROOT, "tasks.json"), JSON.stringify(tasks, null, 2));
}

function fakePaseo(options: { onTimeline?: () => Promise<unknown>; entries?: unknown[] } = {}) {
  const reloaded: string[] = [];
  const archived: string[] = [];
  const refreshed: string[] = [];
  const paseo = {
    agents: {
      ref: (id: string) => ({
        send: async () => undefined,
        reload: async () => reloaded.push(id),
        archive: async () => archived.push(id),
        refresh: async () => {
          refreshed.push(id);
          return { agent: { updatedAt: new Date().toISOString() } };
        },
        status: "running",
        archivedAt: null,
        timeline: {
          refetch: async () => {
            await options.onTimeline?.();
            return { entries: options.entries ?? [] };
          },
        },
      }),
    },
  } as unknown as PaseoApi;
  return { paseo, reloaded, archived, refreshed };
}

test("a completed report needs an approved contract", async () => {
  const pending = { ...task().contract!, status: "pending" as const };
  for (const contract of [null, pending]) {
    ledger([task({ contract })]);
    await assert.rejects(recordReport(null, "worker-1", { status: "completed", summary: "Done" }), /approved contract/);
    assert.equal(readTasks()[0].report, null);
  }
  ledger([task({ contract: null })]);
  const asked = await recordReport(null, "worker-1", { status: "blocked", summary: "Missing input" });
  assert.equal(asked.status, "blocked");
});

test("reopening forgets the old verify and review chats but deleting still archives them", async () => {
  ledger([task({ status: "failed", report, verifyAgentId: "verify-1", reviewAgentId: "review-1" })]);
  const fake = fakePaseo();

  const reopened = await reopenTask(fake.paseo, "T-1", "Wrong text");
  assert.equal(reopened.verifyAgentId, null);
  assert.equal(reopened.reviewAgentId, null);

  ledger([{ ...readTasks()[0], status: "completed" }]);
  await archiveTask(fake.paseo, "T-1");
  assert.deepEqual(fake.archived.sort(), ["review-1", "verify-1", "worker-1"]);
});

test("stall detection watches the review chat while the review runs", async () => {
  ledger([task({ report, verification: { ...running, evidence: [] }, verifyAgentId: "verify-1", reviewAgentId: "review-1" })]);
  const fake = fakePaseo();

  await reconcileTasks(fake.paseo);

  assert.deepEqual(fake.refreshed, ["review-1"]);
});

test("canceling stops the verify chat and a late verdict cannot revive the task", async () => {
  ledger([task({ report, verification: { ...running, evidence: [] }, verifyAgentId: "verify-1" })]);
  const fake = fakePaseo();

  await cancelTask(fake.paseo, "T-1");

  assert.deepEqual(fake.reloaded.sort(), ["verify-1", "worker-1"]);
  await assert.rejects(recordVerification(fake.paseo, "verify-1", { pass: true, evidence: [] }), /canceled/);
  await beginVerification(fake.paseo, "T-1", {
    agentOutcome: "completed",
    failedTools: 0,
    deniedPermissions: 0,
    timedOut: false,
    outOfScopeFiles: [],
    missingArtifacts: [],
    warnings: [],
  });
  assert.equal(readTasks()[0].status, "canceled");
});

test("a completed task cannot be canceled", async () => {
  ledger([task({ status: "completed" })]);

  await assert.rejects(cancelTask(null, "T-1"), /already completed/);
  assert.equal(readTasks()[0].status, "completed");
});

test("a worker turn ending during a cancel does not overwrite the cancel", async () => {
  ledger([task()]);
  const fake = fakePaseo({ onTimeline: () => cancelTask(null, "T-1") });

  await finishWorkerTurn(fake.paseo, "worker-1", "canceled");

  assert.equal(readTasks()[0].status, "canceled");
});

test("task_cancel names the queued tasks that depended on the canceled one", async () => {
  ledger([task(), task({ id: "T-2", status: "queued", dependsOn: ["T-1"], workerAgentId: null })]);
  const tool = chiefTools("chief-chat", async () => undefined).find((entry) => entry.name === "task_cancel");
  assert.ok(tool);

  const result = await tool.execute({ taskId: "T-1" }, { agent: { id: "chief-chat" }, paseo: null } as never);

  assert.deepEqual(JSON.parse(result.text ?? "").waitingOnThis, ["T-2"]);
});

test("an artifact name only matches whole path segments", async () => {
  const entries = ["data.txt", "out/a.txt"].map((name) => ({
    timestamp: "2026-12-06T10:05:00.000Z",
    item: { type: "tool_call", status: "completed", detail: { type: "write", filePath: join(workDir(bot.id), name) } },
  }));
  const current = task({ report: { ...report, artifacts: ["a.txt"] } });

  const signals = await collectSignals(fakePaseo({ entries }).paseo, current, "completed");

  assert.deepEqual(signals.outOfScopeFiles, ["data.txt"]);
});
