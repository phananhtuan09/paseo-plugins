import { it } from "node:test";
import assert from "node:assert/strict";
import {
  OPEN_ITEMS_KEY,
  applyAgentUpdate,
  closeByUser,
  closedItems,
  formatForAgent,
  markGiven,
  openItems,
  readStore,
  requestScan,
  scanPending,
  scanPrompt,
  toJson,
  toolInputSchema,
} from "./open-items.ts";

const t1 = "2026-12-21T10:00:00.000Z";
const t2 = "2026-12-21T10:05:00.000Z";
const t3 = "2026-12-21T10:10:00.000Z";

it("records items with ids and closes them by id", () => {
  const first = applyAgentUpdate(
    null,
    {
      add: [
        { kind: "blocked", title: "Thiếu quyền ghi repo infra", detail: "Push bị 403." },
        { kind: "verify", title: "Chưa test refresh token" },
      ],
    },
    t1,
  );
  assert.deepEqual(first.added.map((item) => item.id), ["i1", "i2"]);
  assert.equal(first.added[0].source, "agent");
  const second = applyAgentUpdate(first.store, { done: ["i1", "i9"] }, t2);
  assert.deepEqual(second.closed, ["i1"]);
  assert.deepEqual(second.unknown, ["i9"]);
  assert.deepEqual(openItems(second.store).map((item) => item.id), ["i2"]);
  assert.equal(closedItems(second.store)[0].closedBy, "agent");
  assert.match(formatForAgent(second.store), /i2 \[verify\] Chưa test refresh token/);
});

it("does not re-add an open item or one the user closed", () => {
  const { store } = applyAgentUpdate(null, { add: [{ kind: "todo", title: "Cập nhật README" }] }, t1);
  const again = applyAgentUpdate(store, { add: [{ kind: "todo", title: "  cập nhật   readme " }] }, t2);
  assert.equal(again.added.length, 0);
  assert.equal(again.skipped.length, 1);
  const closed = closeByUser(again.store, ["i1"], t2);
  assert.equal(closedItems(closed)[0].closedBy, "user");
  const scan = applyAgentUpdate(closed, { add: [{ kind: "todo", title: "Cập nhật README" }], scan: true }, t3);
  assert.equal(scan.added.length, 0);
  assert.match(scanPrompt(closed), /Bỏ qua các việc tôi đã đóng:\n- Cập nhật README/);
});

it("tracks a scan request until the agent answers with scan: true", () => {
  const requested = requestScan(null, t1);
  assert.equal(scanPending(requested), true);
  const answered = applyAgentUpdate(
    requested,
    { add: [{ kind: "propose", title: "Dọn API cũ" }], scan: true },
    t2,
  );
  assert.equal(scanPending(answered.store), false);
  assert.equal(answered.store.scanAdded, 1);
  assert.equal(answered.added[0].source, "scan");
  assert.equal(scanPending(requestScan(answered.store, t3)), true);
});

it("round-trips through agent metadata and ignores malformed values", () => {
  const { store } = applyAgentUpdate(null, { add: [{ kind: "ask", title: "7 hay 30 ngày?" }] }, t1);
  const given = markGiven(store, ["i1"], t2);
  const metadata = { [OPEN_ITEMS_KEY]: toJson(given), other: 1 };
  assert.equal(readStore(metadata)?.items[0].givenAt, t2);
  assert.equal(readStore({ [OPEN_ITEMS_KEY]: { version: 2 } }), null);
  assert.equal(readStore(undefined), null);
});

it("keeps at most 30 closed items", () => {
  let store = applyAgentUpdate(
    null,
    { add: Array.from({ length: 40 }, (_, i) => ({ kind: "todo" as const, title: `Việc ${i}` })) },
    t1,
  ).store;
  store = applyAgentUpdate(store, { done: store.items.map((item) => item.id) }, t2).store;
  assert.equal(closedItems(store).length, 30);
  assert.equal(openItems(store).length, 0);
});

it("rejects tool calls with unknown fields instead of treating them as a list request", () => {
  assert.equal(toolInputSchema.safeParse({ command: "add" }).success, false);
  assert.equal(toolInputSchema.safeParse({}).success, true);
});
