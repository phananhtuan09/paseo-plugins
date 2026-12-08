import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Task } from "../shared/contracts.ts";

// Keep every file this test writes inside a throwaway daemon home.
process.env.PASEO_HOME = mkdtempSync(join(tmpdir(), "paseo-bot-report-test-"));

const { createBotRecord, readServiceCard, ROOT, saveServiceCard } = await import("./store.ts");
const { readTasks, recordReport } = await import("./tasks.ts");
const { workerTaskTools } = await import("./task-tools.ts");

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "T-1",
    chiefAgentId: "chief-chat",
    botId: "bot",
    botName: "Writer",
    objective: "Write a note",
    why: "The owner asked",
    inputs: [],
    criteria: ["note.txt exists"],
    risk: "low",
    dependsOn: [],
    status: "working",
    contract: {
      plan: "Write the note",
      scope: ["note.txt"],
      criteria: [{ number: 1, criterion: "note.txt exists", checks: ["test -f note.txt"] }],
      riskyActions: [],
      risk: "low",
      status: "approved",
      at: "2026-12-06T10:00:00.000Z",
    },
    report: null,
    signals: null,
    verification: { tier: "low", state: "none", note: "", evidence: [] },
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

function ledger(tasks: Task[]): void {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(join(ROOT, "tasks.json"), JSON.stringify(tasks, null, 2));
}

function bot() {
  return createBotRecord({
    name: "Writer",
    soul: "Writes short notes.",
    provider: "claude",
    model: "claude-haiku-5-5",
    modeId: "auto",
    avatar: { kind: "pixel", seed: 1 },
    pinned: false,
  });
}

test("task_report is rejected with a tool error until the service card is non-empty", async () => {
  const writer = bot();
  const current = task({ botId: writer.id, botName: writer.name });
  ledger([current]);

  const reportTool = workerTaskTools(current.id).find((entry) => entry.name === "task_report");
  assert.ok(reportTool);
  const context = { agent: { id: "worker-1" }, paseo: null } as never;

  const missing = await reportTool.execute({ status: "completed", summary: "Wrote note.txt" }, context);
  assert.equal(missing.isError, true);
  assert.match(missing.text ?? "", /Service card missing/);
  assert.match(missing.text ?? "", /memory\/service-card\.md/);

  // A whitespace-only card does not count.
  saveServiceCard(writer.id, "  \n", readServiceCard(writer.id).revision);
  const blank = await reportTool.execute({ status: "completed", summary: "Wrote note.txt" }, context);
  assert.equal(blank.isError, true);
  const untouched = readTasks()[0];
  assert.equal(untouched.status, "working");
  assert.equal(untouched.report, null);
  assert.equal(untouched.needsUser, false);
});

test("the first accepted report names the service card and leaves verification to the turn hook", async () => {
  const writer = bot();
  const current = task({ botId: writer.id, botName: writer.name });
  ledger([current]);
  saveServiceCard(writer.id, "# Service card\n- writes notes\n", readServiceCard(writer.id).revision);

  const recorded = await recordReport(null, "worker-1", {
    status: "completed",
    summary: "Wrote note.txt",
    criteria: [{ criterion: "note.txt exists", evidence: "test -f note.txt", passed: true }],
    artifacts: ["note.txt"],
  });
  assert.equal(recorded.status, "working");
  assert.equal(recorded.verification.state, "none");
  assert.equal(recorded.report?.serviceCard, "memory/service-card.md");
  assert.equal(recorded.history.at(-1)?.to, "working");
});

test("a later accepted report does not repeat the service card", async () => {
  const writer = bot();
  const first = task({ id: "T-1", botId: writer.id, botName: writer.name });
  const second = task({ id: "T-2", botId: writer.id, botName: writer.name, workerAgentId: "worker-2" });
  ledger([
    {
      ...first,
      report: {
        summary: "Wrote note.txt",
        criteria: [],
        artifacts: [],
        notVerified: "",
        question: "",
        serviceCard: "memory/service-card.md",
        at: "2026-12-06T10:10:00.000Z",
      },
    },
    second,
  ]);
  saveServiceCard(writer.id, "# Service card\n- writes notes\n", readServiceCard(writer.id).revision);

  const recorded = await recordReport(null, "worker-2", { status: "completed", summary: "Wrote note2.txt" });
  assert.equal(recorded.report?.serviceCard, "");
});
