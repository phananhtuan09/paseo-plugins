import assert from "node:assert/strict";
import { it } from "node:test";
import type { Event, Group } from "./radar.ts";
import { buildForest, mergePeers, type Node, type Peer, type TreeRow } from "./tree.ts";

const time = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`;
const peer = (id: string, first: number, at = first, hostId = "h"): Peer => ({
  id,
  hostId,
  title: id,
  text: "",
  first: time(first),
  at: time(at),
});
const row = (
  id: string,
  group: Group,
  minute: number,
  { parent = "", peers = [] as Peer[], hostId = "h", waiting = 0, stuck = "" } = {},
): TreeRow => ({
  agent: { ref: { id, hostId }, parentAgent: parent ? { id: parent, hostId } : null },
  peers,
  group,
  waiting,
  signal: { at: time(minute), stuck },
});
type Shape = string | [string, Shape[]];
const shape = (nodes: Node<TreeRow>[]): Shape[] =>
  nodes.map((node) =>
    node.children.length ? [node.row.agent.ref.id, shape(node.children)] : node.row.agent.ref.id,
  );
const message = (id: string, minute: number, text: string, event = "message", serverId?: string) =>
  ({
    seqEnd: minute,
    timestamp: time(minute),
    item: {
      type: "tool_call",
      name: "agent_message",
      agentMessage: { event, sender: { id, serverId, title: id }, text },
    },
  }) as unknown as Event;

it("nests opened sessions and puts a branch where its most urgent session belongs", () => {
  const forest = buildForest([
    row("alone", "wait", 9),
    row("lead", "run", 8),
    row("a", "need", 5, { parent: "lead" }),
    row("b", "wait", 7, { parent: "lead", waiting: 2 }),
    row("b1", "rest", 6, { parent: "b" }),
  ]);
  assert.deepEqual(shape(forest), [["lead", ["a", ["b", ["b1"]]]], "alone"]);
  assert.equal(forest[0].group, "need");
  assert.equal(forest[0].waiting, 2);
  assert.equal(forest[0].signal.at, time(5));
  assert.equal(forest[0].members.length, 5 - 1);
});

it("keeps a session whose parent is not listed, or is on another host, at the top", () => {
  const forest = buildForest([
    row("x", "run", 2, { parent: "archived" }),
    row("p", "run", 1, { hostId: "other" }),
    row("y", "run", 0, { parent: "p" }),
  ]);
  assert.deepEqual(shape(forest), ["x", "p", "y"]);
});

it("nests messaged sessions under the latest sender, without overriding the opener", () => {
  const forest = buildForest([
    row("one", "run", 3),
    row("two", "run", 2),
    row("target", "rest", 1, { peers: [peer("one", 1), peer("two", 2)] }),
    row("child", "rest", 0, { parent: "one", peers: [peer("two", 5)] }),
  ]);
  assert.deepEqual(shape(forest), [["one", ["child"]], ["two", ["target"]]]);
  assert.equal(forest[1].children[0].via, "message");
});

it("never loops when sessions answer each other", () => {
  assert.deepEqual(
    shape(
      buildForest([
        row("lead", "run", 1, { peers: [peer("child", 5)] }),
        row("child", "run", 2, { parent: "lead" }),
        // "first" wrote before "second" answered.
        row("first", "wait", 3, { peers: [peer("second", 2, 3)] }),
        row("second", "wait", 4, { peers: [peer("first", 1, 4)] }),
        row("self", "rest", 5, { peers: [peer("self", 1)] }),
      ]),
    ),
    [["first", ["second"]], ["lead", ["child"]], "self"],
  );
});

it("reads message senders and keeps them after the message leaves the history", () => {
  const known = mergePeers(
    [],
    [message("a", 1, "Làm phần 1"), message("b", 2, "", "finished"), message("a", 3, " Làm tiếp ")],
    "h",
  );
  assert.deepEqual(known, [
    { id: "a", hostId: "h", title: "a", text: "Làm tiếp", first: time(1), at: time(3) },
  ]);
  assert.deepEqual(mergePeers(known, [], "h"), known);
  const more = mergePeers(known, [message("a", 3, "Làm tiếp"), message("c", 4, "x", "message", "far")], "h");
  assert.deepEqual(
    more.map(({ id, hostId, first }) => [id, hostId, first]),
    [
      ["a", "h", time(1)],
      ["c", "far", time(4)],
    ],
  );
});

it("lifts a branch when a session inside it may be stuck", () => {
  const forest = buildForest([
    row("busy", "run", 9),
    row("lead", "run", 3),
    row("a", "run", 5, { parent: "lead" }),
    row("b", "run", 2, { parent: "lead", stuck: "12 phút chạy npm test" }),
  ]);
  assert.deepEqual(shape(forest), [["lead", ["b", "a"]], "busy"]);
  assert.equal(forest[0]!.signal.stuck, "12 phút chạy npm test");
});
