import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SCAN_MARK, TOOL_NAME } from "../shared/open-items.ts";

export type Handle = ReturnType<PluginClientContext["paseo"]["agents"]["ref"]>;
type TimelineHandle = Pick<Handle, "id"> & {
  timeline: Pick<Handle["timeline"], "refetch">;
};
export type Page = Awaited<ReturnType<Handle["timeline"]["refetch"]>>;
export type Event = Pick<
  Page["entries"][number],
  "item" | "timestamp" | "seqEnd"
>;
type Snapshot = Pick<
  PluginAgentSnapshot,
  "status" | "backgroundWork" | "attentionReason" | "lastActivityAt"
> &
  Partial<Pick<PluginAgentSnapshot, "requiresAttention">>;
type Pending = Pick<
  NonNullable<Page["agent"]>["pendingPermissions"][number],
  "kind" | "name" | "title" | "description" | "id" | "input"
>;

export const statusLabels = {
  initializing: "Đang khởi tạo",
  running: "Đang chạy",
  idle: "Đang nghỉ",
  error: "Lỗi",
  closed: "Đã đóng",
} satisfies Record<Snapshot["status"], string>;
export type Status = keyof typeof statusLabels;
const toolStatusLabels = {
  running: "Đang chạy",
  completed: "Đã hoàn tất",
  failed: "Thất bại",
  canceled: "Đã hủy",
};

export const priority = ["question", "permission", "blocked", "running", "idle", "done"] as const;
export type State = (typeof priority)[number];

// Keep only entries that describe user-visible session activity.
// Reasoning/compaction/plugin noise must not move checkpoints or ordering.
const evidenceTypes = [
  "user_message",
  "assistant_message",
  "tool_call",
  "todo",
  "error",
  "notification",
] as const;
export const isEvidenceEntry = (entry: Event) =>
  (evidenceTypes as readonly string[]).includes(entry.item.type);

export function stripRemoteImages(text: string) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_match, alt: string) => alt.trim())
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, (_match, alt: string) => alt.trim())
    .replace(/<img\b[^>]*\balt\s*=\s*"([^"]*)"[^>]*>/gi, (_match, alt: string) => alt.trim())
    .replace(/<img\b[^>]*>/gi, "");
}

export function previewText(text: string) {
  return stripRemoteImages(text)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function pruneRecords<T>(
  record: Record<string, T>,
  keep: number,
  dateOf: (value: T) => string,
) {
  const entries = Object.entries(record);
  if (entries.length <= keep) return record;
  const ranked = entries
    .map(([key, value], index) => ({ key, value, index, date: dateOf(value) }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.index - a.index)
    .slice(0, keep);
  return Object.fromEntries(ranked.map(({ key, value }) => [key, value]));
}

export function excerpt(text: string, length = 280) {
  const clean = text
    .replace(/<paseo-message\b[^>]*\/>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= length) return clean;
  const head = Math.min(110, Math.floor(length / 2));
  return clean.slice(0, head - 1) + "…" + clean.slice(-(length - head));
}

// Radar's own scan turns and open-item tool calls are not session progress.
export function withoutRadarTraffic(entries: Event[]) {
  let scanning = false;
  return entries.filter(({ item }) => {
    if (item.type === "user_message") scanning = item.text.trimStart().startsWith(SCAN_MARK);
    if (scanning) return false;
    return !(item.type === "tool_call" && item.name.includes(TOOL_NAME));
  });
}

export function evidence(
  allEntries: Event[],
  epoch: string,
  pending: Pending[],
  error?: string,
) {
  const entries = withoutRadarTraffic(allEntries);
  // Do not revive an answered question or a failed check from an earlier request.
  const start = entries.findLastIndex(
    ({ item }) =>
      item.type === "user_message" ||
      (item.type === "tool_call" && item.agentMessage?.event === "message"),
  );
  const turn = entries.slice(Math.max(0, start));
  const user = entries[start]?.item;
  const goals = [...new Set(entries.filter(({ item }) => item.type === "user_message").map(({ item }) => item.type === "user_message" ? item.text.trim() : "").filter(Boolean))].slice(-8);
  const goalText = goals.reverse().join("\n\n").replace(/<paseo-message\b[^>]*\/>/g, "").trim();
  const latest = turn.findLast(({ item }) =>
    ["assistant_message", "tool_call", "error", "notification"].includes(
      item.type,
    ),
  );
  const item = latest?.item;
  const todo = turn.findLast((e) => e.item.type === "todo")?.item;
  const missing =
    todo?.type === "todo" &&
    todo.items.find((t) => !t.completed && t.status !== "completed");
  const tool = turn.findLast((e) => e.item.type === "tool_call")?.item;
  const text = item?.type === "assistant_message" ? item.text.trim() : "";
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const question = lines.findLast((line) => /[?？][*_\])"'”]*$/.test(line));
  // Blockers come only from recorded errors;
  // matching words like "bị chặn" in prose produced false alarms.
  const unverified = lines.find((line) =>
    /(?:chưa (?:thể |chạy |được )?(?:test|kiểm thử|kiểm tra|xác minh|xác nhận)|tests? (?:not run|failed)|not (?:tested|verified)|could(?: not|n't) (?:test|verify)|\d+ (?:ca )?(?:thất bại|failed)\b)/i.test(
      line.replace(/\b0 (?:(?:ca|tests?) )?(?:thất bại|failed)\b/gi, ""),
    ),
  );
  const failure =
    item?.type === "error" ||
    (item?.type === "notification" && item.level === "error")
      ? item.message
      : "";
  const warning =
    failure ||
    unverified ||
    (missing && "Chưa đánh dấu xong · " + missing.text) ||
    (tool?.type === "tool_call" && tool.status === "failed"
      ? "Công cụ gần nhất báo lỗi · " + tool.name
      : "");
  const report =
    /^(?:[*#\s-]*)(?:đã (?:hoàn thành|hoàn tất|xong)|hoàn tất|xong|done|completed|task completed|finished)(?:[.!,:\s*]|$)/i.test(
      text,
    );
  const request = pending.find((p) => p.kind === "question") ?? pending[0];
  const questions = request?.kind === "question" ? request.input?.questions : null;
  const first = Array.isArray(questions) ? questions[0] : null;
  const nativeQuestion =
    typeof first?.question === "string" ? first.question.trim() : "";
  const tail = entries.findLast(isEvidenceEntry) ?? entries.at(-1);
  return {
    version: JSON.stringify([
      epoch,
      tail?.seqEnd,
      tail?.timestamp,
      pending.map((p) => p.id),
    ]),
    epoch,
    at: tail?.timestamp,
    goal:
      user?.type === "user_message"
        ? goalText
        : user?.type === "tool_call"
          ? user.agentMessage?.text.trim() ?? ""
          : "",
    native: request
      ? {
          question: request.kind === "question",
          text: excerpt(
            nativeQuestion || request.description || request.title || request.name,
          ),
        }
      : null,
    answer: text,
    progress: excerpt(
      failure ||
        text ||
        (item?.type === "tool_call"
          ? item.name + " · " + toolStatusLabels[item.status]
          : item?.type === "notification"
            ? item.message
            : ""),
    ),
    question: excerpt(question || ""),
    blocker: excerpt(failure),
    warning: excerpt(warning),
    // Only the prose "not tested/verified" match is a guess; errors, todos and tool failures are recorded.
    warningInferred: !failure && !!unverified,
    error: excerpt(error || ""),
    report:
      report &&
      !warning &&
      !/(?:\b(?:step|phase|first|partial)\b|bước|giai đoạn|một phần)/i.test(
        lines[0] || "",
      ) &&
      !/(?:chưa xong|chưa hoàn|còn thiếu|incomplete|not done|remaining work)/i.test(
        text,
      ),
  };
}
export type Evidence = ReturnType<typeof evidence>;

// Minutes a running session may stay silent before it looks stuck, by what it waits for.
// Measured on a month of real sessions: normal waits rarely get this long.
const stuckAfter = { model: 3, tool: 5, shell: 10, subagent: 10 };
// Builds and tests often take minutes, so a command shows its time first.
const SLOW_SHELL = 3;
const MINUTE = 60_000;

type Call = Extract<Event["item"], { type: "tool_call" }>;
const waitKind = ({ detail }: Call) =>
  detail.type === "sub_agent" ? "subagent" : detail.type === "shell" ? "shell" : "tool";

const waitLabel = (item: Call) => {
  if (item.detail.type === "sub_agent") return "chờ agent con";
  const command =
    item.detail.type === "shell"
      ? item.detail.command.trim().replace(/^cd \S+\s*?(?:&&|;|\n)\s*/, "").replace(/\s+/g, " ")
      : "";
  return `chạy ${command || item.name.split("__").at(-1)}`;
};

// Says what a silent running session is waiting for, once that takes long enough to mention.
// Only silence counts: a session that keeps producing activity is never stuck, however long it runs.
// `touchedAt` also covers activity without an entry, such as an answered permission request.
export function silenceOf(entries: readonly Event[], touchedAt: string, now: number) {
  // The running call that may take the longest decides.
  const call = entries
    .flatMap(({ item }) => (item.type === "tool_call" && item.status === "running" ? [item] : []))
    .sort((a, b) => stuckAfter[waitKind(b)] - stuckAfter[waitKind(a)])[0];
  const kind = call ? waitKind(call) : "model";
  const last = Math.max(
    ...[touchedAt, ...entries.map((entry) => entry.timestamp)].map((at) => Date.parse(at) || 0),
  );
  const silent = last ? now - last : 0;
  const stuck = silent > stuckAfter[kind] * MINUTE;
  if (!stuck && !(kind === "shell" && silent > SLOW_SHELL * MINUTE)) return null;
  return {
    stuck,
    text: `${Math.floor(silent / MINUTE)} phút ${call ? waitLabel(call) : "chờ model"}`,
  };
}

export async function readTimeline(handle: TimelineHandle) {
  const page = await handle.timeline.refetch({
    direction: "tail",
    projection: "projected",
    limit: 40,
  });
  if (
    page.error ||
    !page.agent ||
    page.agent.archivedAt ||
    page.agentId !== handle.id ||
    page.agent.id !== handle.id
  )
    throw new Error("Không đọc được phiên.");
  const { agent } = page;
  const details = evidence(
    page.entries,
    page.epoch,
    agent.pendingPermissions,
    agent.lastError,
  );
  return {
    entries: page.entries,
    details: {
      ...details,
      version: JSON.stringify([
        details.version,
        agent.status,
        agent.backgroundWork?.count ?? 0,
      ]),
    },
    status: agent.status,
    busy: !!(
      agent.activeTurn ||
      agent.nextTurnPending ||
      agent.backgroundWork?.count ||
      agent.waitingOn
    ),
    permission: agent.attentionReason === "permission",
    // Measured when the history is read, so a paused panel never counts its own pause.
    silence: agent.status === "running" ? silenceOf(page.entries, agent.updatedAt, Date.now()) : null,
  };
}

export type Timeline = Awaited<ReturnType<typeof readTimeline>>;

const takesMessages = (status: Status) => status === "idle" || status === "running";

export function describe(a: Snapshot, data?: Timeline) {
  const d = data?.details;
  const native =
    !!d?.native || a.attentionReason === "permission" || !!data?.permission;
  const background = a.backgroundWork.count;
  const running =
    a.status === "running" ||
    a.status === "initializing" ||
    data?.status === "running" ||
    data?.status === "initializing" ||
    !!background ||
    !!data?.busy;
  const failed = a.status === "error" || data?.status === "error";
  // Paseo itself marks a finished turn the user has not looked at yet.
  const finished =
    !running &&
    !native &&
    !failed &&
    a.attentionReason === "finished" &&
    a.requiresAttention !== false;
  const state: State = native
    ? d?.native?.question
      ? "question"
      : "permission"
    : failed
      ? "blocked"
      : running
        ? "running"
        : d?.question
          ? "question"
          : d?.blocker
            ? "blocked"
            : d?.report || finished
              ? "done"
              : "idle";
  const warning = !running && !native ? d?.warning || "" : "";
  const summary = native
    ? d?.native?.text || "Xem yêu cầu trong Paseo."
    : failed
      ? d?.error || d?.blocker || "Paseo báo lỗi phiên."
      : state === "question"
        ? d?.question
        : state === "blocked"
          ? d?.blocker
          : background
            ? background + " tiến trình đang chạy nền"
            : d?.progress;
  // Work left after the turn may run forever, so only an open turn can be stuck.
  const silence = state === "running" && a.status === "running" ? data?.silence : null;
  const stuck = silence?.stuck ? silence.text : "";
  // A command that takes a while but is not suspicious yet.
  const slow = silence && !silence.stuck ? silence.text : "";
  const at = d?.at && d.at > a.lastActivityAt ? d.at : a.lastActivityAt;
  // The timeline version uses the filtered activity's epoch and tail sequence.
  const checkpoint = [d?.version, state, background];
  return {
    state,
    status: a.status,
    native,
    finished,
    // Where the state came from: Paseo itself or a guess from the agent's text.
    source: (state === "question" || (state === "done" && !finished)
      ? "guess"
      : "paseo") as "paseo" | "guess",
    warningInferred: !!warning && !!d?.warningInferred,
    warning,
    at,
    background,
    stuck,
    slow,
    summary:
      summary ||
      (running ? "Chờ cập nhật từ agent." : "Chưa thấy kết luận của agent."),
    checkpointVersion: JSON.stringify(checkpoint),
    version: JSON.stringify([...checkpoint, a.lastActivityAt]),
    // A running session takes messages too; Paseo queues them until the turn ends.
    canSend:
      !!data && !data.details.error && !native && takesMessages(a.status) && takesMessages(data.status),
  };
}
export type Signal = ReturnType<typeof describe>;

export type Checkpoint = { version: string; state: State; status?: Status; at: string };

function savedCheckpointVersion(version: string) {
  // Older checkpoints stored the signal version, sometimes wrapped with a report id.
  try {
    let parts: unknown = JSON.parse(version);
    if (Array.isArray(parts) && parts.length === 2 && typeof parts[0] === "string") {
      parts = JSON.parse(parts[0]);
    }
    if (Array.isArray(parts) && parts.length === 4) {
      return JSON.stringify(parts.slice(0, 3));
    }
  } catch {
    return version;
  }
  return version;
}

export function changedSince(
  key: string,
  signal: Signal,
  seen: Record<string, Checkpoint>,
) {
  const previous = seen[key];
  return !previous || savedCheckpointVersion(previous.version) !== signal.checkpointVersion ||
    (previous.status !== undefined && previous.status !== signal.status);
}

// The list shows four groups, ordered by how much they need the user.
export const groups = ["need", "wait", "run", "rest"] as const;
export type Group = (typeof groups)[number];

// need: Paseo confirms the agent is stopped until the user acts.
// wait: the agent stopped and left something to look at, including guesses from its text.
export function groupOf(
  signal: Pick<Signal, "state" | "native" | "status" | "finished">,
  warning: boolean,
  waiting: number,
): Group {
  if (signal.native || signal.state === "blocked") return "need";
  if (signal.state === "running") return "run";
  if (signal.finished) return "wait";
  if (signal.status === "closed") return "rest";
  return signal.state === "question" || warning || waiting ? "wait" : "rest";
}

type Ranked = { group: Group; waiting: number; signal: Pick<Signal, "at" | "stuck"> };

// The oldest request comes first; sessions that may be stuck lead the
// running ones, followed by those with items waiting on the user.
export function compareRows(a: Ranked, b: Ranked) {
  const newest = Date.parse(b.signal.at) - Date.parse(a.signal.at);
  return (
    groups.indexOf(a.group) - groups.indexOf(b.group) ||
    (a.group === "need"
      ? -newest
      : (a.group === "run"
          ? Number(!!b.signal.stuck) - Number(!!a.signal.stuck) ||
            Number(b.waiting > 0) - Number(a.waiting > 0)
          : 0) || newest)
  );
}

// `version` is the history the user answered. It is null for a message written while the session
// was working: its history keeps moving, so the message only has to be deliverable.
export async function sendReply(
  handle: TimelineHandle & Pick<Handle, "send">,
  version: string | null,
  input: string,
) {
  const text = input.trim();
  if (!text) throw new Error("Nhập phản hồi trước khi gửi.");
  const current = await readTimeline(handle);
  if (
    !takesMessages(current.status) ||
    current.permission ||
    current.details.native ||
    current.details.error ||
    (version !== null &&
      (current.details.version !== version || current.status !== "idle" || current.busy))
  ) {
    throw new Error("Phiên đã thay đổi. Hãy xem lại trước khi gửi.");
  }
  await handle.send(text, { activeTurnBehavior: "queue" });
}
