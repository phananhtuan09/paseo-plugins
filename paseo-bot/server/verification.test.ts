import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { PaseoApi } from "@getpaseo/client";
import type { Task, TaskSignals } from "../shared/contracts.ts";

// Keep every file this test writes inside a throwaway daemon home.
process.env.PASEO_HOME = mkdtempSync(join(tmpdir(), "paseo-bot-verify-test-"));

const { createBotRecord, ROOT } = await import("./store.ts");
const { beginVerification, readTasks, recordContract } = await import("./tasks.ts");

function task(botId: string, overrides: Partial<Task> = {}): Task {
  return {
    id: "T-1",
    chiefAgentId: "chief-chat",
    botId,
    botName: "Dev",
    objective: "Write a note",
    why: "The owner asked",
    inputs: [],
    criteria: ["note.txt exists"],
    risk: "low",
    dependsOn: [],
    status: "working",
    contract: {
      plan: "Write the file",
      scope: ["note.txt"],
      criteria: [{ number: 1, criterion: "note.txt exists", checks: ["test -f note.txt"] }],
      riskyActions: [],
      risk: "low",
      status: "approved",
      at: "2026-12-06T10:00:00.000Z",
    },
    report: {
      summary: "Wrote note.txt",
      criteria: [{ criterion: "note.txt exists", evidence: "test -f note.txt", passed: true }],
      artifacts: ["note.txt"],
      notVerified: "",
      question: "",
      serviceCard: "memory/service-card.md",
      at: "2026-12-06T10:10:00.000Z",
    },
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

function signals(warnings: string[]): TaskSignals {
  return {
    agentOutcome: "completed",
    failedTools: warnings.length,
    deniedPermissions: 0,
    timedOut: false,
    outOfScopeFiles: [],
    missingArtifacts: [],
    warnings,
  };
}

function fakePaseo() {
  const created: Record<string, unknown>[] = [];
  const sends: string[] = [];
  const paseo = {
    providers: {
      snapshot: async () => ({ entries: [{ provider: "claude", enabled: true, status: "ready" }] }),
    },
    workspaces: {
      create: async () => ({ id: "wks-1" }),
      ref: () => ({
        refresh: async () => ({ id: "wks-1" }),
        agents: {
          create: async (input: Record<string, unknown>) => {
            created.push(input);
            return { id: "verify-1" };
          },
        },
      }),
    },
    agents: {
      ref: () => ({ send: async (text: string) => sends.push(text) }),
    },
  } as unknown as PaseoApi;
  return { paseo, created, sends };
}

function ledger(tasks: Task[]): void {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(join(ROOT, "tasks.json"), JSON.stringify(tasks, null, 2));
}

function bot() {
  return createBotRecord({
    name: "Dev",
    soul: "Writes notes.",
    provider: "claude",
    model: "claude-sonnet-5-5",
    modeId: "auto",
    avatar: { kind: "pixel", seed: 1 },
    pinned: false,
  });
}

test("low risk with warnings starts the medium verification chat instead of blocking", async () => {
  const dev = bot();
  const current = task(dev.id, { status: "working" });
  ledger([current]);
  const fake = fakePaseo();

  await beginVerification(fake.paseo, current.id, signals(["1 failed tool call"]));

  const stored = readTasks()[0];
  assert.equal(stored.status, "working");
  assert.equal(stored.verification.tier, "medium");
  assert.equal(stored.verification.state, "running");
  assert.equal(stored.verifyAgentId, "verify-1");
  assert.equal(stored.history.some((entry) => entry.to === "blocked"), false);
  assert.equal(fake.created.length, 1);
  assert.match(String(fake.created[0].title), /^Verify T-1/);
  assert.equal(fake.sends.length, 0, "no immediate Chief wake for the warning");
});

test("an out-of-range criterion number is rejected without changing the task", async () => {
  const dev = bot();
  const current = task(dev.id, { status: "working", contract: null });
  ledger([current]);
  const fake = fakePaseo();

  await assert.rejects(
    recordContract(fake.paseo, "worker-1", {
      plan: "Write the file",
      scope: ["note.txt"],
      criteria: [{ number: 3, criterion: "no such criterion", checks: ["test -f note.txt"] }],
      risk: "low",
    }),
    /out of range/,
  );

  const stored = readTasks()[0];
  assert.equal(stored.status, "working");
  assert.equal(stored.contract, null);
});

test("low risk with clean signals still completes directly", async () => {
  const dev = bot();
  const current = task(dev.id, { status: "working" });
  ledger([current]);
  const fake = fakePaseo();

  await beginVerification(fake.paseo, current.id, signals([]));

  const stored = readTasks()[0];
  assert.equal(stored.status, "completed");
  assert.equal(stored.verification.tier, "low");
  assert.equal(stored.verification.state, "passed");
  assert.equal(stored.verifyAgentId, null);
  assert.equal(fake.created.length, 0);
  assert.equal(stored.history.some((entry) => entry.to === "blocked"), false);
});
