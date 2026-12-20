import { it } from "node:test";
import assert from "node:assert/strict";
import {
  action,
  applyReport,
  badges,
  statusChange,
  statusLabels,
  changedSince,
  compareSignals,
  describe,
  evidence,
  needsInput,
  readTimeline,
  recommend,
  recommendationEligible,
  sendReply,
  warningVisible,
  makeReportRequest,
  parseReport,
  reportFailureStatus,
  withoutReportTraffic,
  canAskReport,
  stripRemoteImages,
  previewText,
  pruneRecords,
  reportTimedOut,
  MAX_REPORT_FIELD,
  type Event,
  type Handle,
  type Page,
} from "./radar.ts";

const at = "2026-12-20T10:00:00Z";
const base = {
  status: "idle" as const,
  backgroundWork: { count: 0 },
  attentionReason: null,
  lastActivityAt: at,
};
const ev = (item: Event["item"], seqEnd: number): Event => ({
  item,
  seqEnd,
  timestamp: at,
});

const prompt = ev({ type: "user_message", text: "Build the feature" }, 1);
const question = ev(
  { type: "assistant_message", text: "Should I keep the existing API?" },
  2,
);
const permission = {
  id: "permission-a",
  provider: "claude",
  kind: "tool",
  name: "shell",
  title: "Run tests",
} as const;

function timeline(
  entries: Event[] = [prompt, question],
  patch: Partial<NonNullable<Page["agent"]>> = {},
  epoch = "e",
) {
  // Only the SDK fields read by Radar are populated in this fixture.
  const agent = {
    id: "agent-a",
    status: "idle",
    pendingPermissions: [],
    backgroundWork: { count: 0 },
    lastUserMessageAt: at,
    ...patch,
  } as NonNullable<Page["agent"]>;
  return { agentId: agent.id, agent, epoch, entries, error: null } as Page;
}

function fixture(initial = timeline()) {
  let page = initial;
  let lastLimit = 0;
  const sent: Array<{ text: string; options: Parameters<Handle["send"]>[1] }> =
    [];
  const handle = {
    id: "agent-a",
    timeline: {
      async refetch(options: Parameters<Handle["timeline"]["refetch"]>[0]) {
        lastLimit = options?.limit ?? 0;
        return { ...page, entries: page.entries.slice(-lastLimit) };
      },
    },
    async send(text: string, options: Parameters<Handle["send"]>[1]) {
      sent.push({ text, options });
    },
  };
  return {
    handle,
    sent,
    get lastLimit() { return lastLimit; },
    setPage(next: Page) {
      page = next;
    },
  };
}

it("recognizes questions and discards earlier questions after a new prompt", () => {
  const result = evidence([prompt, question], "e", []);
  assert.match(result.question, /existing API/);
  assert.equal(result.goal, "Build the feature");
  const complete = evidence(
    [
      question,
      ev({ type: "user_message", text: "Yes, proceed" }, 3),
      ev({ type: "assistant_message", text: "Done." }, 4),
    ],
    "e",
    [],
  );
  assert.equal(complete.question, "");
  assert.equal(complete.report, true);
});

it("flags unfinished todos and explicit verification gaps without inventing progress", () => {
  const result = evidence(
    [
      prompt,
      ev(
        { type: "todo", items: [{ text: "Tablet check", completed: false }] },
        2,
      ),
      ev({ type: "assistant_message", text: "Desktop and mobile passed." }, 3),
    ],
    "e",
    [],
  );
  assert.match(result.warning, /Tablet check/);
  assert.equal(result.report, false);
  const incomplete = evidence(
    [
      prompt,
      ev({ type: "assistant_message", text: "Done.\nNot verified on iOS." }, 2),
    ],
    "e",
    [],
  );
  assert.match(incomplete.warning, /Not verified/);
  assert.equal(incomplete.report, false);
  assert.equal(
    evidence(
      [prompt, ev({ type: "assistant_message", text: "0 failed" }, 2)],
      "e",
      [],
    ).warning,
    "",
  );
});

it("distinguishes idle, running in background, error, and explicit completion", async () => {
  const unknown = describe(base);
  assert.equal(unknown.state, "idle");
  assert.equal(unknown.canSend, false);
  assert.equal(action(unknown), null);
  const idle = describe(
    base,
    await readTimeline(fixture(timeline([prompt])).handle),
  );
  assert.equal(idle.state, "idle");
  assert.equal(idle.canSend, true);
  assert.equal(action(idle)?.label, "Tiếp tục");
  const running = describe({ ...base, backgroundWork: { count: 1 } });
  assert.equal(running.state, "running");
  assert.equal(action(running), null);
  assert.equal(describe({ ...base, status: "error" }).state, "blocked");
  const done = describe(
    base,
    await readTimeline(
      fixture(
        timeline([prompt, ev({ type: "assistant_message", text: "Done." }, 2)]),
      ).handle,
    ),
  );
  assert.equal(done.state, "done");
  assert.equal(action(done)?.label, "Rà soát");
});

it("recognizes native questions and permissions and disables text replies", async () => {
  const pending = fixture(timeline([], { pendingPermissions: [permission] }));
  const signal = describe(base, await readTimeline(pending.handle));
  assert.equal(signal.state, "permission");
  assert.equal(signal.native, true);
  assert.equal(signal.canSend, false);
  assert.equal(action(signal), null);
  pending.setPage(
    timeline([], {
      pendingPermissions: [{
        ...permission,
        kind: "question",
        title: "Question",
        input: { questions: [{ question: "Which case first?" }] },
      }],
    }),
  );
  const ask = describe(base, await readTimeline(pending.handle));
  assert.equal(ask.state, "question");
  assert.equal(ask.summary, "Which case first?");
  assert.equal(action(ask), null);
});

it("sorts urgent sessions and recommends the oldest urgent request before warnings or active work", async () => {
  const older = describe({
    ...base,
    attentionReason: "permission",
    lastActivityAt: "2026-12-20T09:00:00Z",
  });
  const asking = describe(base, await readTimeline(fixture().handle));
  const running = describe({ ...base, status: "running" });
  assert.equal(needsInput(asking.state), true);
  assert.equal(recommend([running, asking, older]), older);
  assert.deepEqual(
    [running, older, asking].sort(compareSignals).map((s) => s.state),
    ["question", "permission", "running"],
  );
  assert.equal(recommend([running, asking]), asking);
});

it("scopes dismissed warnings and catch-up checkpoints to the session version", async () => {
  const warning = describe(
    base,
    await readTimeline(
      fixture(
        timeline([
          prompt,
          ev({ type: "assistant_message", text: "Not verified." }, 2),
        ]),
      ).handle,
    ),
  );
  const saved = { "host-a:agent-a": warning.version };
  const seen = {
    "host-a:agent-a": {
      version: warning.checkpointVersion,
      state: warning.state,
      at: warning.at,
    },
  };
  assert.equal(warningVisible("host-a:agent-a", warning, saved), false);
  assert.equal(recommendationEligible("host-a:agent-a", warning, saved), false);
  assert.equal(warningVisible("host-b:agent-a", warning, saved), true);
  assert.equal(changedSince("host-a:agent-a", warning, seen), false);
  assert.equal(changedSince("host-b:agent-a", warning, seen), true);
  const revised = describe(base, await readTimeline(fixture(timeline([
    prompt,
    ev({ type: "assistant_message", text: "Not verified." }, 3),
  ])).handle));
  assert.equal(warningVisible("host-a:agent-a", revised, saved), true);
  assert.equal(recommendationEligible("host-a:agent-a", revised, saved), true);
  assert.equal(changedSince("host-a:agent-a", revised, seen), true);
});

it("sends the confirmed draft to the selected handle with queue semantics", async () => {
  const selected = fixture();
  const other = fixture();
  const initial = await readTimeline(selected.handle);
  await sendReply(selected.handle, initial.details.version, " Keep it. ");
  assert.deepEqual(selected.sent, [
    { text: "Keep it.", options: { activeTurnBehavior: "queue" } },
  ]);
  assert.deepEqual(other.sent, []);
});

it("rejects a stale draft, a different epoch, and an unexpected agent identity", async () => {
  const target = fixture();
  const initial = await readTimeline(target.handle);
  target.setPage(
    timeline([
      prompt,
      question,
      ev({ type: "user_message", text: "Already answered" }, 3),
    ]),
  );
  await assert.rejects(
    sendReply(target.handle, initial.details.version, "Yes"),
    /Phiên đã thay đổi/,
  );
  target.setPage(timeline([prompt, question], {}, "replacement"));
  await assert.rejects(
    sendReply(target.handle, initial.details.version, "Yes"),
    /Phiên đã thay đổi/,
  );
  target.setPage(timeline([prompt, question], { id: "different-agent" }));
  await assert.rejects(
    sendReply(target.handle, initial.details.version, "Yes"),
    /Không đọc được phiên/,
  );
  assert.equal(target.sent.length, 0);
});

it("rejects sending when the session gains a permission, starts working, or cannot be read", async () => {
  const target = fixture();
  const initial = await readTimeline(target.handle);
  const pages = [
    timeline([prompt, question], { pendingPermissions: [permission] }),
    timeline([prompt, question], { status: "running" }),
    timeline([prompt, question], { nextTurnPending: true }),
    { ...timeline(), error: "disconnected" },
  ];
  for (const page of pages) {
    target.setPage(page);
    await assert.rejects(
      sendReply(target.handle, initial.details.version, "Yes"),
    );
  }
  assert.equal(target.sent.length, 0);
});

it("does not treat a partial completion report as a completed task", () => {
  const result = evidence(
    [
      prompt,
      ev({ type: "assistant_message", text: "Completed the first step." }, 2),
    ],
    "e",
    [],
  );
  assert.equal(result.report, false);
});

it("remembers delegated requests and ignores agent status notifications as goals", () => {
  const message = (event: "message" | "finished") =>
    ev({
      type: "tool_call",
      name: "agent_message",
      callId: event,
      status: "completed",
      error: null,
      detail: { type: "plain_text", text: event },
      agentMessage: { event, sender: { id: "source" }, text: event },
    } as Event["item"], 3);
  const entries = [prompt, question, message("message"), message("finished")];
  const result = evidence(entries, "epoch", []);
  assert.equal(result.goal, "message");
  assert.equal(result.question, "");
  assert.equal(evidence([...entries, prompt], "epoch", []).goal, "Build the feature");
});

it("keeps Paseo status first and separates actionable hints from results", () => {
  for (const status of ["idle", "closed", "running", "initializing", "error"] as const) {
    assert.deepEqual(badges(status, "done", false), [status]);
    assert.deepEqual(badges(status, "question", true), [status, "question", "verify"]);
  }
  assert.deepEqual(badges("idle", "permission", false), ["idle", "permission"]);
  assert.deepEqual(badges("error", "blocked", false), ["error"]);
});

it("reads legacy checkpoints and notices a native status change", () => {
  const signal = describe(base);
  const saved = { version: signal.version, at, state: signal.state };
  assert.equal(changedSince("a", signal, { a: saved }), false);
  assert.equal(changedSince("a", signal, { a: { ...saved, status: "closed" } }), true);
});

it("ignores report-only traffic after marking seen, but notices a new user request", async () => {
  const target = fixture(timeline([prompt]));
  const before = describe(base, await readTimeline(target.handle));
  const saved = { version: before.checkpointVersion, state: before.state, status: before.status, at: before.at };
  const seen = { a: saved };
  const legacySeen = { a: { ...saved, version: before.version } };
  const id = "rr-checkpoint";
  const reportAt = "2026-12-20T10:01:00Z";
  const report = { hasBlockers: true, hasRemaining: true, requests: "Build the feature", changes: "None", progress: "Waiting", remaining: "Implementation", decisions: "None", blockers: "Missing API specification", recentChanges: "None", nextStep: "Clarify API" };
  const reportEntries: Event[] = [
    prompt,
    { ...ev({ type: "user_message", text: makeReportRequest("Summarize the session", id) }, 2), timestamp: reportAt },
    { ...ev({ type: "assistant_message", text: JSON.stringify({ radarReport: { id, report } }) }, 3), timestamp: reportAt },
  ];
  target.setPage(timeline(reportEntries.slice(0, 2)));
  const requested = describe({ ...base, lastActivityAt: reportAt }, await readTimeline(target.handle));
  assert.equal(changedSince("a", requested, seen), false);
  target.setPage(timeline(reportEntries));
  const local = describe({ ...base, lastActivityAt: reportAt }, await readTimeline(target.handle));
  const reported = { ...local, state: "blocked" as const, warning: report.remaining, version: JSON.stringify([local.version, id]) };
  assert.notEqual(local.version, before.version);
  assert.equal(changedSince("a", reported, seen), false);
  assert.equal(changedSince("a", reported, legacySeen), false);
  assert.equal(changedSince("a", reported, { a: { ...saved, version: reported.version } }), false);
  assert.equal(warningVisible("a", reported, { a: local.version }), true);
  assert.equal(warningVisible("a", reported, { a: reported.version }), false);

  const newAt = "2026-12-20T10:02:00Z";
  target.setPage(timeline([...reportEntries, { ...ev({ type: "user_message", text: "Add a new test" }, 4), timestamp: newAt }]));
  const next = describe({ ...base, lastActivityAt: newAt }, await readTimeline(target.handle));
  assert.equal(changedSince("a", next, seen), true);
  assert.equal(changedSince("a", next, legacySeen), true);

  target.setPage(timeline(reportEntries, {}, "replacement"));
  const reset = describe({ ...base, lastActivityAt: reportAt }, await readTimeline(target.handle));
  assert.equal(changedSince("a", reset, seen), true);
});

it("distinguishes closed from idle in Vietnamese without enabling replies to closed sessions", async () => {
  assert.equal(statusLabels.idle, "Đang nghỉ");
  assert.equal(statusLabels.closed, "Đã đóng");
  assert.equal(statusChange("idle", "closed"), "Đang nghỉ → Đã đóng");
  assert.equal(statusChange("running", "idle"), "Đang chạy → Đang nghỉ");
  assert.equal(statusChange("initializing", "error"), "Đang khởi tạo → Lỗi");
  const data = await readTimeline(fixture().handle);
  assert.equal(describe(base, data).canSend, true);
  assert.equal(describe({ ...base, status: "closed" }, data).canSend, false);
});

it("accepts only a complete exact JSON report envelope for the active request", () => {
  const id = "rr-a1";
  const report = { hasBlockers: false, hasRemaining: true, requests: "Keep API", changes: "Added route", progress: "Typecheck passed", remaining: "Browser check", decisions: "Keep API", blockers: "None", recentChanges: "Route added", nextStep: "Run browser check" };
  const json = JSON.stringify({ radarReport: { id, report } });
  assert.deepEqual(parseReport(json, id), report);
  assert.equal(parseReport(json, "rr-other"), null);
  assert.equal(parseReport(`Report: ${json}`, id), null);
  assert.equal(parseReport(JSON.stringify({ radarReport: { id, report: { ...report, remaining: "..." } } }), id), null);
  assert.equal(parseReport(JSON.stringify({ radarReport: { id, report: { ...report, blockers: "" } } }), id), null);
  assert.deepEqual(parseReport("```json\n" + json + "\n```", id), report);
  assert.equal(parseReport(JSON.stringify({ radarReport: { id, report: { ...report, progress: "x".repeat(MAX_REPORT_FIELD + 1) } } }), id), null);
});

it("blocks report requests while a text question is pending", () => {
  assert.equal(canAskReport({ canSend: true, state: "question" }), false);
  assert.equal(canAskReport({ canSend: true, state: "idle" }), true);
  assert.equal(canAskReport({ canSend: true, state: "done" }), true);
  assert.equal(canAskReport({ canSend: false, state: "idle" }), false);
  assert.equal(canAskReport({ canSend: false, state: "running" }), false);
});

it("strips remote images and flattens markdown for previews", () => {
  assert.equal(
    stripRemoteImages('![alt](http://x/y.png) text <img src="http://x" alt="pic">'),
    "alt text pic",
  );
  assert.equal(previewText("# Title\n- item `x` **bold** [link](http://y)"), "Title item x bold link");
});

it("prunes settings records to the newest entries and times out pending reports", () => {
  const record = {
    a: { at: "2026-01-01" },
    b: { at: "2026-03-01" },
    c: { at: "2026-02-01" },
  };
  assert.deepEqual(Object.keys(pruneRecords(record, 2, (v) => v.at)).sort(), ["b", "c"]);
  const tied = { a: "1", b: "2", c: "3" };
  assert.deepEqual(Object.keys(pruneRecords(tied, 2, () => "")).sort(), ["b", "c"]);
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(reportTimedOut({ requestedAt: "2026-12-20T11:49:00Z" }, now), true);
  assert.equal(reportTimedOut({ requestedAt: "2026-12-20T11:55:00Z" }, now), false);
  assert.equal(reportTimedOut({ requestedAt: "" }, now), false);
  assert.equal(reportTimedOut({}, now), false);
});

it("removes only exact report traffic while preserving ordinary prose mentioning radarReport", () => {
  const reportReq = makeReportRequest("Summarize this session", "rr-z");
  const entries = [
    ev({ type: "user_message", text: reportReq }, 1),
    ev({ type: "assistant_message", text: JSON.stringify({ radarReport: { id: "rr-z", report: { requests: "a" } } }) }, 2),
    ev({ type: "user_message", text: "Continue the task" }, 3),
    ev({ type: "assistant_message", text: "The string \"radarReport\" appeared in a log; continue the user's task." }, 4),
  ];
  assert.deepEqual(withoutReportTraffic(entries).map((entry) => entry.seqEnd), [3, 4]);
  // An orphan reply whose request fell outside the read window is dropped alone.
  assert.deepEqual(withoutReportTraffic(entries.slice(1)).map((entry) => entry.seqEnd), [3, 4]);
});

it("ignores reasoning noise from the report turn when building the evidence version", () => {
  const done = ev({ type: "assistant_message", text: "Done." }, 2);
  const before = evidence([prompt, done], "e", []);
  const id = "rr-noise";
  const after = evidence([
    prompt,
    done,
    ev({ type: "user_message", text: makeReportRequest("Summarize", id) }, 3),
    ev({ type: "reasoning", text: "thinking about the report" }, 4),
    ev({ type: "assistant_message", text: JSON.stringify({ radarReport: { id, report: {} } }) }, 5),
    ev({ type: "reasoning", text: "trailing noise" }, 6),
  ], "e", []);
  assert.equal(after.version, before.version);
  assert.equal(after.at, before.at);
});

it("preserves a delegated agent turn after a report turn", () => {
  const id = "rr-delegated";
  const delegated = ev({
    type: "tool_call",
    name: "agent_message",
    callId: "d1",
    status: "completed" as const,
    error: null,
    detail: { type: "plain_text", text: "delegated request" },
    agentMessage: {
      event: "message" as const,
      sender: { id: "source" },
      text: "delegated request",
    },
  } as Event["item"], 6);
  const refusal = ev({ type: "assistant_message", text: "ack delegated" }, 7);
  const entries = [
    prompt,
    ev({ type: "assistant_message", text: "Done." }, 2),
    ev({ type: "user_message", text: makeReportRequest("Summarize", id) }, 3),
    ev({ type: "reasoning", text: "noise" }, 4),
    ev({ type: "assistant_message", text: JSON.stringify({ radarReport: { id, report: {} } }) }, 5),
    delegated,
    refusal,
  ];
  assert.deepEqual(
    withoutReportTraffic(entries).map((entry) => entry.seqEnd),
    [1, 2, 6, 7],
  );
  const result = evidence(entries, "e", []);
  assert.equal(result.goal, "delegated request");
  assert.equal(result.answer, "ack delegated");
});

it("keeps multiple user goals while excluding report request and reply from analysis", () => {
  const id = "rr-goals";
  const request = makeReportRequest("Hãy báo cáo ngắn gọn trong Radar", id);
  const response = JSON.stringify({ radarReport: { id, report: { requests: "Keep public API", changes: "Added search", progress: "Tests passed", remaining: "Docs", decisions: "Keep API", blockers: "None", recentChanges: "Search", nextStep: "Update docs" } } });
  const entries = [
    ev({ type: "user_message", text: "Implement search while preserving the public API and add tests." }, 1),
    ev({ type: "assistant_message", text: "Started implementation." }, 2),
    ev({ type: "user_message", text: "Also keep the existing keyboard navigation behavior." }, 3),
    ev({ type: "user_message", text: request }, 4),
    ev({ type: "assistant_message", text: response }, 5),
  ];
  const result = evidence(entries, "e", []);
  assert.match(result.goal, /public API/);
  assert.match(result.goal, /keyboard navigation/);
  assert.doesNotMatch(result.goal, /báo cáo ngắn/);
  assert.doesNotMatch(result.progress, /Keep public API/);
});

it("retains short user requests and the end of long requests", () => {
  const result = evidence([
    ev({ type: "user_message", text: "Không deploy" }, 1),
    ev({ type: "user_message", text: "Keep these details " + "a".repeat(340) + " and preserve the last requirement." }, 2),
    ev({ type: "user_message", text: "Không đổi quyền" }, 3),
  ], "e", []);
  assert.match(result.goal, /Không deploy/);
  assert.match(result.goal, /Không đổi quyền/);
  assert.match(result.goal, /last requirement/);
});

it("keeps automatic reads bounded while retaining a report turn in a long session", async () => {
  const entries = Array.from(
    { length: 75 },
    (_, i) => ev({ type: i === 0 ? "user_message" : "assistant_message", text: `event ${i}` } as Event["item"], i + 1),
  );
  entries.push(
    ev({ type: "user_message", text: makeReportRequest("Summarize all active requests", "rr-long") }, 76),
    ev({ type: "assistant_message", text: "{\"radarReport\":{}}" }, 77),
  );
  const target = fixture(timeline(entries));
  const data = await readTimeline(target.handle);
  assert.equal(target.lastLimit, 40);
  assert.equal(data.entries.length, 40);
  assert.ok(
    data.entries.some(
      (entry) => entry.item.type === "user_message" && entry.item.text.includes("rr-long"),
    ),
  );
});

it("stops waiting for a report on session failure or closure even without a timeline", () => {
  for (const status of ["error", "closed"] as const) {
    assert.equal(reportFailureStatus(status), status);
    assert.equal(reportFailureStatus("idle", status), status);
  }
  for (const status of ["idle", "running", "initializing"] as const) {
    assert.equal(reportFailureStatus(status, status), undefined);
  }
});

it("keeps full requests and Markdown answers for the session reader", () => {
  const request = "First paragraph\n\n" + "more details ".repeat(50);
  const answer = "**Results**\n\n- first\n- " + "evidence ".repeat(70) + "\n\nDone";
  const result = evidence([
    ev({ type: "user_message", text: request }, 1),
    ev({ type: "assistant_message", text: answer }, 2),
  ], "epoch", []);
  assert.equal(result.goal, request.trim());
  assert.equal(result.answer, answer);
  assert.ok(result.progress.length <= 280);
});

it("uses the agent update for priorities and drafts without changing the catch-up checkpoint", async () => {
  const local = describe(base, await readTimeline(fixture(timeline([prompt])).handle));
  const report = {
    hasBlockers: false, hasRemaining: true, requests: "Keep API",
    changes: "Added route", progress: "Tests passed", remaining: "Check browser",
    decisions: "Keep API", blockers: "None", recentChanges: "Route added",
    nextStep: "Run browser check",
  };
  const updated = applyReport(local, "r1", report);
  assert.equal(updated.summary, report.progress);
  assert.equal(updated.warning, report.remaining);
  assert.equal(updated.checkpointVersion, local.checkpointVersion);
  assert.equal(recommend([local, updated]), updated);
  assert.match(action(updated)!.draft, /từng việc còn lại/);
  assert.ok(!action(updated)!.draft.includes(report.nextStep));
  const blocked = applyReport(local, "r2", { ...report, hasBlockers: true, blockers: "Missing access" });
  assert.equal(blocked.state, "blocked");
  assert.equal(action(blocked)?.label, "Gỡ vướng");
  const decision = applyReport(local, "r3", { ...report, decisionNeeded: "Which browser?" });
  assert.equal(decision.state, "question");
  assert.equal(decision.summary, "Which browser?");
  assert.equal(action(decision)?.label, "Làm rõ");
  assert.equal(recommend([updated, decision]), decision);
  const clear = applyReport(local, "r4", { ...report, hasRemaining: false });
  assert.equal(recommend([clear, local]), local);
  assert.equal(action(clear)?.label, "Rà soát");
  const native = { ...local, native: true, canSend: false };
  assert.equal(applyReport(native, "r5", report), native);
  const question = describe(base, await readTimeline(fixture().handle));
  assert.equal(applyReport(question, "r6", report).summary, question.summary);
});
