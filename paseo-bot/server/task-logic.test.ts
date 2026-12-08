import assert from "node:assert/strict";
import test from "node:test";
import type { Task, TaskContract } from "../shared/contracts.ts";
import {
  buildSignals,
  canReopen,
  contractAutoApproves,
  effectiveRisk,
  criterionText,
  groups,
  nextTaskId,
  parseTaskReport,
  planWake,
  shouldWake,
  stallReason,
  startableTasks,
  summarizeTasks,
  TASK_STATUSES,
  transition,
  verificationTier,
  harnessBlocked,
  visibleTasks,
} from "./task-logic.ts";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "T-41",
    chiefAgentId: "chief-chat",
    botId: "dev",
    botName: "Dev",
    objective: "Export orders to CSV",
    why: "The owner needs the report",
    inputs: [],
    criteria: ["GET /orders/export returns a CSV", "Cancelled orders are included"],
    risk: "medium",
    dependsOn: [],
    status: "working",
    contract: null,
    report: null,
    signals: null,
    verification: { tier: "medium", state: "none", note: "", evidence: [] },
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

function contract(overrides: Partial<TaskContract> = {}): TaskContract {
  return {
    plan: "Add the route and a test",
    scope: ["src/orders/", "tests/orders-export.test.ts"],
    criteria: [
      { number: 1, criterion: "GET /orders/export returns a CSV", checks: ["npm test -- orders-export"] },
      { number: 2, criterion: "Cancelled orders are included", checks: ["npm test -- orders-export"] },
    ],
    riskyActions: [],
    risk: "medium",
    status: "pending",
    at: "2026-12-06T10:01:00.000Z",
    ...overrides,
  };
}

test("task ids continue after the highest one", () => {
  assert.equal(nextTaskId([]), "T-1");
  assert.equal(nextTaskId(["T-9", "T-41", "T-2"]), "T-42");
});

test("the ledger accepts exactly the eight task states", () => {
  assert.deepEqual([...TASK_STATUSES], [
    "queued",
    "working",
    "input-required",
    "blocked",
    "failed",
    "stalled",
    "completed",
    "canceled",
  ]);
});

test("Chief is woken for report events only, never for queued, working or canceled", () => {
  assert.equal(shouldWake("queued"), false);
  assert.equal(shouldWake("working"), false);
  assert.equal(shouldWake("canceled"), false);
  assert.equal(shouldWake("input-required"), true);
  assert.equal(shouldWake("blocked"), true);
  assert.equal(shouldWake("failed"), true);
  assert.equal(shouldWake("stalled"), true);
  assert.equal(shouldWake("completed"), true);
});

test("wake events inside one 2-minute window are batched, with a fake clock", () => {
  const windowMs = 2 * 60_000;
  // Nothing sent yet: the first event goes at once.
  assert.deepEqual(planWake(0, 1_000, windowMs), { sendNow: true, delayMs: 0 });
  // A second event 10 s after the wake waits for the rest of the window.
  assert.deepEqual(planWake(1_000, 11_000, windowMs), { sendNow: false, delayMs: 110_000 });
  // The next event after the window ends is sent at once.
  assert.deepEqual(planWake(1_000, 121_000, windowMs), { sendNow: true, delayMs: 0 });
});

test("a worker may raise risk but not lower it", () => {
  assert.equal(effectiveRisk(task(), "high"), "high");
  assert.equal(effectiveRisk(task(), "low"), "medium");
  assert.equal(contractAutoApproves(task(), contract({ risk: "low" })), false);
});

test("low risk with warnings uses the medium verification path", () => {
  const clean = buildSignals({
    agentOutcome: "completed",
    failedTools: 0,
    deniedPermissions: 0,
    timedOut: false,
    outOfScopeFiles: [],
    missingArtifacts: [],
  });
  const warning = buildSignals({
    agentOutcome: "completed",
    failedTools: 1,
    deniedPermissions: 0,
    timedOut: false,
    outOfScopeFiles: [],
    missingArtifacts: [],
  });
  assert.equal(verificationTier(task({ risk: "low" }), clean), "low");
  assert.equal(verificationTier(task({ risk: "low" }), warning), "medium");
  assert.equal(verificationTier(task({ risk: "medium" }), warning), "medium");
  assert.equal(verificationTier(task({ risk: "high" }), warning), "high");
  const flagged = task({
    risk: "low",
    report: {
      summary: "done",
      criteria: [],
      artifacts: [],
      notVerified: "a risk",
      question: "",
      serviceCard: "",
      at: "2026-12-06T10:10:00.000Z",
    },
  });
  assert.equal(verificationTier(flagged, clean), "low");
  assert.equal(verificationTier({ ...flagged, risk: "medium" }, clean), "medium");
});

test("a task can be reopened at most twice", () => {
  assert.equal(canReopen(0), true);
  assert.equal(canReopen(1), true);
  assert.equal(canReopen(2), false);
  assert.equal(canReopen(3), false);
});

test("a contract auto-approves only with a numbered check for every criterion", () => {
  assert.equal(contractAutoApproves(task(), contract()), true);
  assert.equal(
    contractAutoApproves(
      task(),
      contract({ criteria: [{ number: 1, criterion: "GET /orders/export returns a CSV", checks: ["npm test"] }] }),
    ),
    false,
  );
  assert.equal(
    contractAutoApproves(
      task(),
      contract({
        criteria: [
          { number: 1, criterion: "GET /orders/export returns a CSV", checks: ["npm test"] },
          { number: 2, criterion: "Cancelled orders are included", checks: ["  "] },
        ],
      }),
    ),
    false,
  );
  const risky = contract({ riskyActions: ["deletes the old export table"] });
  assert.equal(contractAutoApproves(task(), risky), false);
});

test("criterion numbers auto-approve regardless of the worker's text", () => {
  const reworded = contract({
    criteria: [
      { number: 1, criterion: "something short", checks: ["curl :3000/orders/export"] },
      { number: 2, criterion: "", checks: ["npm test"] },
    ],
  });
  assert.equal(contractAutoApproves(task(), reworded), true);
  assert.equal(criterionText(task(), reworded.criteria[0]), "GET /orders/export returns a CSV");
  assert.equal(criterionText(task(), reworded.criteria[1]), "Cancelled orders are included");
});

test("old contracts without numbers still display their stored text", () => {
  const legacy = { criterion: "Legacy criterion text", checks: ["npm test"] };
  assert.equal(criterionText(task(), legacy), "Legacy criterion text");
});

test("a worker may raise risk but not lower it", () => {
  assert.equal(effectiveRisk(task(), "high"), "high");
  assert.equal(effectiveRisk(task(), "low"), "medium");
  assert.equal(contractAutoApproves(task(), contract({ risk: "low" })), false);
});

test("groups and counts put waiting work in attention and running work in active", () => {
  const tasks = [
    task({ id: "T-1", status: "queued" }),
    task({ id: "T-2", status: "working" }),
    task({ id: "T-3", status: "input-required", needsUser: true }),
    task({ id: "T-4", status: "failed" }),
    task({ id: "T-5", status: "completed" }),
    task({ id: "T-6", status: "canceled" }),
  ];
  const grouped = groups(tasks);
  assert.deepEqual(grouped.attention.map((entry) => entry.id), ["T-3", "T-4"]);
  assert.deepEqual(grouped.active.map((entry) => entry.id), ["T-1", "T-2"]);
  assert.deepEqual(grouped.done.map((entry) => entry.id), ["T-5", "T-6"]);
  assert.deepEqual(summarizeTasks(tasks), { total: 6, active: 2, needsAnswer: 1, needsAttention: 2 });
});

test("stall detection follows errors, closes and 30 quiet minutes", () => {
  const now = new Date("2026-12-06T11:00:00.000Z");
  assert.equal(stallReason(task(), { status: "running", archived: false, lastActivityAt: "2026-12-06T10:59:00.000Z" }, now), null);
  assert.equal(stallReason(task(), { status: "error", archived: false, lastActivityAt: "2026-12-06T10:59:00.000Z" }, now), "The worker chat failed");
  assert.equal(stallReason(task(), { status: "closed", archived: false, lastActivityAt: null }, now), "The worker chat was closed");
  assert.equal(stallReason(task(), { status: "running", archived: true, lastActivityAt: null }, now), "The worker chat was closed");
  assert.equal(stallReason(task(), { status: "idle", archived: false, lastActivityAt: "2026-12-06T10:29:00.000Z" }, now), "No activity for 30 minutes");
  // Waiting tasks do not stall; the worker is not the one holding them up.
  assert.equal(stallReason(task({ status: "input-required" }), null, now), null);
});

test("a completed dependency unlocks a queued task", () => {
  const tasks = [
    task({ id: "T-40", status: "completed", botId: "dev", workerAgentId: "a" }),
    task({ id: "T-41", status: "queued", botId: "writer", dependsOn: ["T-40"] }),
    task({ id: "T-42", status: "queued", botId: "ops", dependsOn: ["T-41"] }),
  ];
  assert.deepEqual(startableTasks(tasks).map((entry) => entry.id), ["T-41"]);
  const afterWriter = [
    tasks[0],
    { ...tasks[1], status: "working" as const },
    { ...tasks[2], dependsOn: ["T-40"] },
  ];
  // Writer is busy with T-41, so the next task for the same bot waits.
  const sameBot = [...afterWriter, task({ id: "T-43", status: "queued", botId: "writer" })];
  assert.deepEqual(startableTasks(sameBot).map((entry) => entry.id), ["T-42"]);
});

test("a transition records history and ends a terminal task", () => {
  const done = transition(task(), "completed", "Checks passed", new Date("2026-12-06T10:42:00.000Z"));
  assert.equal(done.status, "completed");
  assert.equal(done.endedAt, "2026-12-06T10:42:00.000Z");
  assert.deepEqual(done.history.at(-1), {
    at: "2026-12-06T10:42:00.000Z",
    from: "working",
    to: "completed",
    note: "Checks passed",
  });
  const reopened = transition(done, "working", "Reopened", new Date("2026-12-06T10:50:00.000Z"));
  assert.equal(reopened.endedAt, null);
});

test("a report written as a fenced JSON block is parsed when the tool was not used", () => {
  const text = [
    "The export works.",
    "```json",
    JSON.stringify({
      status: "completed",
      summary: "Added GET /orders/export",
      criteria: [{ criterion: "returns a CSV", evidence: "curl -> text/csv", passed: true }],
      artifacts: ["/tmp/out.csv"],
      notVerified: "Large exports untested",
    }),
    "```",
  ].join("\n");
  const parsed = parseTaskReport(text);
  assert.equal(parsed?.status, "completed");
  assert.equal(parsed?.summary, "Added GET /orders/export");
  assert.equal(parsed?.artifacts[0], "/tmp/out.csv");
  assert.equal(parseTaskReport("no report here"), null);
});

test("objective signals attach every warning the plugin can see", () => {
  const signals = buildSignals({
    agentOutcome: "failed",
    failedTools: 2,
    deniedPermissions: 1,
    timedOut: true,
    outOfScopeFiles: ["src/auth.ts"],
    missingArtifacts: ["/tmp/out.csv"],
  });
  assert.deepEqual(signals.warnings, [
    "Agent turn failed",
    "2 failed tool calls",
    "1 denied permission",
    "A command timed out",
    "Files outside the declared scope: src/auth.ts",
    "Declared artifacts are missing: /tmp/out.csv",
  ]);
  const clean = buildSignals({
    agentOutcome: "completed",
    failedTools: 0,
    deniedPermissions: 0,
    timedOut: false,
    outOfScopeFiles: [],
    missingArtifacts: [],
  });
  assert.deepEqual(clean.warnings, []);
});

test("a contract that is not auto-approved falls into blocked, which wakes Chief", () => {
  const incomplete = contract({ criteria: [{ number: 1, criterion: "GET /orders/export returns a CSV", checks: [] }] });
  assert.equal(contractAutoApproves(task(), incomplete), false);
  assert.equal(shouldWake("blocked"), true);
  assert.equal(contractAutoApproves(task(), contract()), true);
  assert.equal(shouldWake("working"), false);
});

test("numbered contracts cover all criteria even when the worker text differs", () => {
  const long = task({
    criteria: [
      "File /tmp/paseo-chief-e2e/x.txt exists.",
      "cat of the file prints exactly `hi`, and diff against the expected text `hi` shows no difference.",
      "Report the cat and diff outputs.",
    ],
  });
  const numbered = contract({
    criteria: [
      { number: 1, criterion: "x", checks: ["test -f /tmp/paseo-chief-e2e/x.txt"] },
      { number: 2, criterion: "", checks: ["cat /tmp/paseo-chief-e2e/x.txt", "diff /tmp/paseo-chief-e2e/x.txt /tmp/paseo-chief-e2e/y.txt"] },
      { number: 3, criterion: "report", checks: ["include both outputs in evidence"] },
    ],
  });
  assert.equal(contractAutoApproves(long, numbered), true);
  const missing = contract({
    criteria: [
      { number: 1, criterion: "x", checks: ["test -f /tmp/paseo-chief-e2e/x.txt"] },
      { number: 2, criterion: "cat", checks: ["cat /tmp/paseo-chief-e2e/x.txt"] },
    ],
  });
  assert.equal(contractAutoApproves(long, missing), false);
});

test("a tool call the harness blocked before running is not a failed tool call", () => {
  const blocked = {
    type: "tool_result",
    content: "<tool_use_error>Blocked: standalone sleep 45. To wait for a condition, use Monitor.</tool_use_error>",
    is_error: true,
  };
  assert.equal(harnessBlocked(blocked), true);
  assert.equal(harnessBlocked(blocked.content), true);
  assert.equal(harnessBlocked({ type: "tool_result", content: "Exit code 1\nnpm ERR!", is_error: true }), false);
  assert.equal(harnessBlocked({ type: "tool_result", content: "<tool_use_error>InputValidationError: x</tool_use_error>" }), false);
  assert.equal(harnessBlocked(null), false);
});

test("deleted tasks are hidden from the visible list", () => {
  const kept = task({ id: "T-1" });
  const deleted = task({ id: "T-2", status: "completed", archivedAt: "2026-12-07T15:00:00.000Z" });
  assert.deepEqual(visibleTasks([kept, deleted]).map((entry) => entry.id), ["T-1"]);
});
