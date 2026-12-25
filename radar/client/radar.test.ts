import { it } from "node:test";
import assert from "node:assert/strict";
import {
  statusLabels,
  changedSince,
  compareRows,
  describe,
  evidence,
  groupOf,
  readTimeline,
  sendReply,
  stripRemoteImages,
  silenceOf,
  previewText,
  pruneRecords,
  type Event,
  type Handle,
  type Page,
} from "./radar.ts";
import { SCAN_MARK, TOOL_NAME } from "../shared/open-items.ts";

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
  const idle = describe(
    base,
    await readTimeline(fixture(timeline([prompt])).handle),
  );
  assert.equal(idle.state, "idle");
  assert.equal(idle.canSend, true);
  const running = describe({ ...base, backgroundWork: { count: 1 } });
  assert.equal(running.state, "running");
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
});

it("recognizes native questions and permissions and disables text replies", async () => {
  const pending = fixture(timeline([], { pendingPermissions: [permission] }));
  const signal = describe(base, await readTimeline(pending.handle));
  assert.equal(signal.state, "permission");
  assert.equal(signal.native, true);
  assert.equal(signal.canSend, false);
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
});

it("groups sessions by what they need from the user", () => {
  const signal = {
    state: "idle" as const,
    native: false,
    status: "idle" as const,
    finished: false,
  };
  const cases: [Parameters<typeof groupOf>, string][] = [
    [[{ ...signal, state: "permission", native: true }, false, 0], "need"],
    [[{ ...signal, state: "question", native: true }, false, 0], "need"],
    [[{ ...signal, state: "blocked", status: "error" }, false, 0], "need"],
    [[{ ...signal, state: "running", status: "running" }, false, 3], "run"],
    [[{ ...signal, state: "done", finished: true }, false, 0], "wait"],
    [[{ ...signal, state: "question" }, false, 0], "wait"],
    [[signal, true, 0], "wait"],
    [[signal, false, 2], "wait"],
    [[{ ...signal, state: "done" }, false, 0], "rest"],
    [[signal, false, 0], "rest"],
    [[{ ...signal, status: "closed" }, true, 2], "rest"],
  ];
  for (const [input, group] of cases) assert.equal(groupOf(...input), group);
});

it("puts the oldest request first and running sessions that may be stuck or have waiting items ahead", () => {
  const row = (group: Parameters<typeof compareRows>[0]["group"], minute: number, waiting = 0, stuck = "") => ({
    group,
    waiting,
    signal: { at: `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`, stuck },
  });
  const rows = [
    row("rest", 9),
    row("run", 4, 0, "6 phút chờ model"),
    row("run", 8),
    row("run", 2, 1),
    row("need", 7),
    row("wait", 1),
    row("need", 3),
    row("wait", 5),
  ];
  assert.deepEqual(
    rows.sort(compareRows).map((item) => [item.group, new Date(item.signal.at).getUTCMinutes()]),
    [["need", 3], ["need", 7], ["wait", 5], ["wait", 1], ["run", 4], ["run", 2], ["run", 8], ["rest", 9]],
  );
});

it("scopes catch-up checkpoints to the session version", async () => {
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
  const seen = {
    "host-a:agent-a": {
      version: warning.checkpointVersion,
      state: warning.state,
      at: warning.at,
    },
  };
  assert.equal(changedSince("host-a:agent-a", warning, seen), false);
  assert.equal(changedSince("host-b:agent-a", warning, seen), true);
  const revised = describe(base, await readTimeline(fixture(timeline([
    prompt,
    ev({ type: "assistant_message", text: "Not verified." }, 3),
  ])).handle));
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

it("queues a message written while the session works, but not past a permission or a closed session", async () => {
  const target = fixture(timeline([prompt], { status: "running" }));
  const running = await readTimeline(target.handle);
  assert.equal(describe({ ...base, status: "running" }, running).canSend, true);
  assert.equal(describe({ ...base, backgroundWork: { count: 1 } }, await readTimeline(fixture().handle)).canSend, true);
  // The history moved on and the turn may even have ended in the meantime.
  target.setPage(timeline([prompt, question], { status: "running" }));
  await sendReply(target.handle, null, "Then add tests");
  target.setPage(timeline());
  await sendReply(target.handle, null, "And docs");
  assert.deepEqual(target.sent, [
    { text: "Then add tests", options: { activeTurnBehavior: "queue" } },
    { text: "And docs", options: { activeTurnBehavior: "queue" } },
  ]);
  for (const page of [
    timeline([prompt], { status: "running", pendingPermissions: [permission] }),
    timeline([prompt], { status: "closed" }),
    timeline([prompt], { status: "error" }),
  ]) {
    target.setPage(page);
    await assert.rejects(sendReply(target.handle, null, "No"), /Phiên đã thay đổi/);
  }
  assert.equal(target.sent.length, 2);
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

it("reads legacy checkpoints and notices a native status change", () => {
  const signal = describe(base);
  const saved = { version: signal.version, at, state: signal.state };
  assert.equal(changedSince("a", signal, { a: saved }), false);
  assert.equal(changedSince("a", signal, { a: { ...saved, status: "closed" } }), true);
});

it("distinguishes closed from idle in Vietnamese without enabling replies to closed sessions", async () => {
  assert.equal(statusLabels.idle, "Đang nghỉ");
  assert.equal(statusLabels.closed, "Đã đóng");
  const data = await readTimeline(fixture().handle);
  assert.equal(describe(base, data).canSend, true);
  assert.equal(describe({ ...base, status: "closed" }, data).canSend, false);
});

it("strips remote images and flattens markdown for previews", () => {
  assert.equal(
    stripRemoteImages('![alt](http://x/y.png) text <img src="http://x" alt="pic">'),
    "alt text pic",
  );
  assert.equal(previewText("# Title\n- item `x` **bold** [link](http://y)"), "Title item x bold link");
});

it("prunes settings records to the newest entries", () => {
  const record = {
    a: { at: "2026-01-01" },
    b: { at: "2026-03-01" },
    c: { at: "2026-02-01" },
  };
  assert.deepEqual(Object.keys(pruneRecords(record, 2, (v) => v.at)).sort(), ["b", "c"]);
  const tied = { a: "1", b: "2", c: "3" };
  assert.deepEqual(Object.keys(pruneRecords(tied, 2, () => "")).sort(), ["b", "c"]);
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

it("keeps automatic reads bounded in a long session", async () => {
  const entries = Array.from(
    { length: 77 },
    (_, i) => ev({ type: i === 0 ? "user_message" : "assistant_message", text: `event ${i}` } as Event["item"], i + 1),
  );
  const target = fixture(timeline(entries));
  const data = await readTimeline(target.handle);
  assert.equal(target.lastLimit, 40);
  assert.equal(data.entries.length, 40);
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

it("never infers a blocker from prose and marks text-based states as guesses", async () => {
  const listing = describe(
    base,
    await readTimeline(
      fixture(
        timeline([
          prompt,
          ev({ type: "assistant_message", text: "Nhãn là một trong: Chờ quyền / Hỏi / Bị chặn / Xong.\nKhông thể tiếp tục nếu thiếu API." }, 2),
        ]),
      ).handle,
    ),
  );
  assert.notEqual(listing.state, "blocked");

  const failed = describe(
    base,
    await readTimeline(
      fixture(timeline([prompt, ev({ type: "error", message: "Build failed" } as Event["item"], 2)])).handle,
    ),
  );
  assert.equal(failed.state, "blocked");
  assert.equal(failed.source, "paseo");

  const asked = describe(base, await readTimeline(fixture().handle));
  assert.equal(asked.state, "question");
  assert.equal(asked.source, "guess");

  const untested = describe(
    base,
    await readTimeline(
      fixture(timeline([prompt, ev({ type: "assistant_message", text: "Done.\nNot verified on iOS." }, 2)])).handle,
    ),
  );
  assert.equal(untested.warningInferred, true);
  const todo = describe(
    base,
    await readTimeline(
      fixture(
        timeline([prompt, ev({ type: "todo", items: [{ text: "Tablet check", completed: false }] }, 2)]),
      ).handle,
    ),
  );
  assert.equal(todo.warningInferred, false);
});

it("treats Paseo's unread finished turn as a confirmed completion", () => {
  const finished = describe({ ...base, attentionReason: "finished", requiresAttention: true });
  assert.equal(finished.finished, true);
  assert.equal(finished.state, "done");
  assert.equal(finished.source, "paseo");
  assert.equal(describe({ ...base, attentionReason: "finished", requiresAttention: false }).finished, false);
  assert.equal(describe({ ...base, status: "running", attentionReason: "finished", requiresAttention: true }).finished, false);
});

it("ignores Radar scan turns and open-item tool calls as session activity", () => {
  const answer = ev({ type: "assistant_message", text: "Đã sửa xong middleware." }, 2);
  const scan = ev({ type: "user_message", text: `${SCAN_MARK}: hãy rà lại toàn bộ phiên` }, 3);
  const tool = (seq: number) =>
    ev(
      {
        type: "tool_call",
        name: `mcp__paseo__${TOOL_NAME}`,
        status: "completed",
      } as Event["item"],
      seq,
    );
  const reply = ev({ type: "assistant_message", text: "Đã ghi 2 việc." }, 5);
  const plain = evidence([prompt, answer], "e", []);
  const scanned = evidence([prompt, answer, scan, tool(4), reply], "e", []);
  assert.equal(scanned.answer, "Đã sửa xong middleware.");
  assert.equal(scanned.goal, "Build the feature");
  assert.equal(scanned.version, plain.version);
  // A normal turn that records items keeps its own answer.
  const recorded = evidence([prompt, answer, tool(3)], "e", []);
  assert.equal(recorded.answer, "Đã sửa xong middleware.");
  assert.equal(recorded.warning, "");
});

it("calls a session stuck only when it has been silent longer than its current wait allows", () => {
  const now = Date.parse(at) + 60 * 60_000;
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const call = (minutes: number, detail: object, status = "running", name = "Bash") =>
    ({
      seqEnd: 1,
      timestamp: ago(minutes),
      item: { type: "tool_call", callId: "c", name, status, detail, error: null },
    }) as unknown as Event;
  const shell = { type: "shell", command: "cd /repo && npm test" };
  const other = { type: "plain_text" };
  const agent = { type: "sub_agent", log: "" };
  const check = (entries: Event[], touched: number) => silenceOf(entries, ago(touched), now);
  const said = (minutes: number) => ({ ...question, timestamp: ago(minutes) });

  assert.deepEqual(check([said(4)], 4), { stuck: true, text: "4 phút chờ model" });
  assert.equal(check([said(3)], 3), null);
  // Activity without a new entry, such as an answered permission request.
  assert.equal(check([said(6)], 1), null);
  // A command shows its time first and only looks stuck much later.
  assert.equal(check([call(3, shell)], 3), null);
  assert.deepEqual(check([call(9, shell)], 9), { stuck: false, text: "9 phút chạy npm test" });
  assert.deepEqual(check([call(14, shell)], 14), { stuck: true, text: "14 phút chạy npm test" });
  const lines = { type: "shell", command: "cd /repo\nnpm run build\n" };
  assert.equal(check([call(4, lines)], 4)?.text, "4 phút chạy npm run build");
  assert.equal(check([call(5, other)], 5), null);
  assert.deepEqual(check([call(6, other, "running", "mcp__web__open_page")], 6), {
    stuck: true,
    text: "6 phút chạy open_page",
  });
  assert.equal(check([call(10, agent)], 10), null);
  assert.deepEqual(check([call(12, agent)], 12), { stuck: true, text: "12 phút chờ agent con" });
  // The call that may take the longest decides.
  assert.equal(check([call(8, agent), call(8, other)], 8), null);
  // A long command is fine while other work in the same turn keeps moving.
  assert.equal(check([call(40, shell), call(2, shell, "completed")], 2), null);
  assert.equal(silenceOf([], "", now), null);
});

it("marks only open turns as stuck, never permission waits or background work", async () => {
  const old = { status: "running", updatedAt: at } as const;
  const read = async (patch: Partial<NonNullable<Page["agent"]>>) =>
    readTimeline(fixture(timeline([prompt], { ...old, ...patch })).handle);
  const running = { ...base, status: "running" as const };
  assert.match(describe(running, await read({})).stuck, /phút chờ model$/);
  assert.equal(describe(running, await read({ pendingPermissions: [permission] })).stuck, "");
  assert.equal(
    describe(
      { ...base, backgroundWork: { count: 1 } },
      await read({ status: "idle", backgroundWork: { count: 1 } as never }),
    ).stuck,
    "",
  );
  // Becoming stuck is not a new result, so it does not mark the session as changed.
  const data = await read({});
  assert.equal(
    describe(running, data).checkpointVersion,
    describe(running, { ...data, silence: null }).checkpointVersion,
  );
});
