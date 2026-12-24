import { compareRows, groups, type Event, type Group, type Signal } from "./radar.ts";

type Address = { id: string; hostId: string };

// The messages one other session sent to this one, reduced to the newest text.
export type Peer = Address & { title: string; text: string; first: string; at: string };

const same = (a: Address, b: Address) => a.id === b.id && a.hostId === b.hostId;

// Paseo records the sender of each message between agents; nothing is read from the text.
// Known senders are kept, so a message leaving the bounded history does not drop them.
export function mergePeers(known: readonly Peer[], entries: readonly Event[], hostId: string) {
  const peers = [...known];
  for (const { item, timestamp } of entries) {
    if (item.type !== "tool_call" || item.agentMessage?.event !== "message") continue;
    const { sender, text } = item.agentMessage;
    const from = { id: sender.id, hostId: sender.serverId ?? hostId };
    const index = peers.findIndex((peer) => same(peer, from));
    const previous = peers[index];
    if (previous && previous.at >= timestamp) continue;
    const next = {
      ...from,
      title: sender.title ?? previous?.title ?? "",
      text: text.trim(),
      first: previous?.first ?? timestamp,
      at: timestamp,
    };
    if (previous) peers[index] = next;
    else peers.push(next);
  }
  return peers.sort((a, b) => a.at.localeCompare(b.at));
}

export interface TreeRow {
  agent: { ref: Address; parentAgent: Address | null };
  peers: readonly Peer[];
  group: Group;
  waiting: number;
  signal: Pick<Signal, "at">;
}

export interface Node<T> {
  row: T;
  parent: Node<T> | null;
  // How the parent reached this session: it opened it, or only sent it a message.
  via: "opened" | "message" | null;
  children: Node<T>[];
  // This session and every one below it.
  members: T[];
  // The group, waiting items and time of the whole branch, for sorting.
  group: Group;
  waiting: number;
  signal: { at: string };
}

// Places every session once. Opened sessions sit under the one that opened them;
// others sit under the session that messaged them last, unless that would close a loop.
export function buildForest<T extends TreeRow>(rows: readonly T[]): Node<T>[] {
  const nodes = rows.map(
    (row): Node<T> => ({
      row,
      parent: null,
      via: null,
      children: [],
      members: [],
      group: row.group,
      waiting: 0,
      signal: { at: row.signal.at },
    }),
  );
  const keyOf = ({ id, hostId }: Address) => JSON.stringify([hostId, id]);
  const byKey = new Map(nodes.map((node) => [keyOf(node.row.agent.ref), node]));
  const attach = (node: Node<T>, address: Address, via: "opened" | "message") => {
    const parent = byKey.get(keyOf(address));
    if (!parent) return;
    for (let at: Node<T> | null = parent; at; at = at.parent) if (at === node) return;
    node.parent = parent;
    node.via = via;
    parent.children.push(node);
  };
  for (const node of nodes)
    if (node.row.agent.parentAgent) attach(node, node.row.agent.parentAgent, "opened");
  // The session that wrote first leads when two sessions message each other.
  nodes
    .flatMap((node) => {
      const peer = node.parent ? undefined : node.row.peers.at(-1);
      return peer ? [{ node, peer }] : [];
    })
    .sort((a, b) => a.peer.first.localeCompare(b.peer.first))
    .forEach(({ node, peer }) => attach(node, peer, "message"));

  const settle = (node: Node<T>) => {
    node.children.forEach(settle);
    node.children.sort(compareRows);
    node.members = [node.row, ...node.children.flatMap((child) => child.members)];
    node.group = groups.find((group) => node.members.some((row) => row.group === group))!;
    node.waiting = node.members.reduce((total, row) => total + row.waiting, 0);
    // The most urgent sessions decide the time: the oldest request, otherwise the newest activity.
    const times = node.members
      .filter((row) => row.group === node.group)
      .map((row) => row.signal.at)
      .sort();
    node.signal = { at: (node.group === "need" ? times[0] : times.at(-1))! };
  };
  const roots = nodes.filter((node) => !node.parent);
  roots.forEach(settle);
  return roots.sort(compareRows);
}

export function findNode<T extends TreeRow>(nodes: readonly Node<T>[], row: T): Node<T> | null {
  for (const node of nodes) {
    const found = node.row === row ? node : findNode(node.children, row);
    if (found) return found;
  }
  return null;
}
