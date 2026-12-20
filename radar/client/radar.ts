import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";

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
>;
type Pending = Pick<
  NonNullable<Page["agent"]>["pendingPermissions"][number],
  "kind" | "name" | "title" | "description" | "id" | "input"
>;

export const statusLabels = {
  initializing: "Đang khởi tạo",
  running: "Đang chạy",
  idle: "Đang nghỉ",
  error: "Lỗi",
  closed: "Đang nghỉ",
} satisfies Record<Snapshot["status"], string>;
export type Status = keyof typeof statusLabels;
const toolStatusLabels = {
  running: "Đang chạy",
  completed: "Đã hoàn tất",
  failed: "Thất bại",
  canceled: "Đã hủy",
};

export function statusChange(previous: Status | undefined, current: Status) {
  if (!previous || statusLabels[previous] === statusLabels[current]) {
    return "Có cập nhật mới";
  }
  return statusLabels[previous] + " → " + statusLabels[current];
}

export const priority = ["question", "permission", "blocked", "running", "idle", "done"] as const;
export type State = (typeof priority)[number];
export const needsInput = (state: State) => priority.indexOf(state) < 3;

export function badges(status: Status, state: State, warning: boolean) {
  const result: (Status | "question" | "permission" | "blocked" | "verify")[] = [status];
  if (state === "question" || state === "permission" || state === "blocked") {
    result.push(state);
  }
  if (warning) result.push("verify");
  return result;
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

export type AgentReport = {
  decisionNeeded?: string;
  hasBlockers: boolean;
  hasRemaining: boolean;
  requests: string;
  changes: string;
  progress: string;
  remaining: string;
  decisions: string;
  blockers: string;
  recentChanges: string;
  nextStep: string;
};
export type ReportEnvelope = { id: string; report: AgentReport };
const reportFields = ["requests", "changes", "progress", "remaining", "decisions", "blockers", "recentChanges", "nextStep"] as const;

export function makeReportRequest(prompt: string, id: string) {
  return `${prompt.trim()}\n\nHãy trả lời CHỈ bằng JSON hợp lệ theo envelope này, không thêm markdown: {"radarReport":{"id":"${id}","report":{"decisionNeeded":"","hasBlockers":false,"hasRemaining":false,"requests":"...","changes":"...","progress":"...","remaining":"...","decisions":"...","blockers":"...","recentChanges":"...","nextStep":"..."}}}. Hai cờ boolean phải phản ánh chính xác các trường tương ứng; không suy đoán. Giữ nguyên id chính xác.`;
}

export function parseReport(text: string, id: string): AgentReport | null {
  try {
    const value = JSON.parse(text.trim()) as { radarReport?: ReportEnvelope };
    const envelope = value.radarReport;
    if (!envelope || envelope.id !== id || !envelope.report) return null;
    if (envelope.report.decisionNeeded !== undefined && typeof envelope.report.decisionNeeded !== "string") return null;
    if (typeof envelope.report.hasBlockers !== "boolean" || typeof envelope.report.hasRemaining !== "boolean") return null;
    if (reportFields.some((field) => typeof envelope.report[field] !== "string" || !envelope.report[field].trim() || /^\.{3,}$/.test(envelope.report[field].trim()))) return null;
    return envelope.report;
  } catch {
    return null;
  }
}

export function withoutReportTraffic(entries: Event[]) {
  return entries.filter(({ item }) => {
    const text = item.type === "assistant_message" ? item.text : item.type === "user_message" ? item.text : "";
    if (item.type === "user_message" && text.includes('"radarReport"') && text.includes("Giữ nguyên id chính xác.")) return false;
    if (!text.trim().startsWith("{")) return true;
    try {
      const value = JSON.parse(text.trim()) as { radarReport?: { id?: unknown; report?: unknown } };
      return !(typeof value.radarReport?.id === "string" && value.radarReport.report && typeof value.radarReport.report === "object");
    } catch { return true; }
  });
}

export function reportFailureStatus(status: Status, timelineStatus?: Status) {
  if (status === "error" || status === "closed") return status;
  if (timelineStatus === "error" || timelineStatus === "closed") return timelineStatus;
}

export function reportIsStale(report: { activitySeq: number }, latestSeq: number) {
  return latestSeq > report.activitySeq;
}

export function evidence(
  entries: Event[],
  epoch: string,
  pending: Pending[],
  error?: string,
) {
  entries = withoutReportTraffic(entries);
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
  const blocker = lines.find((line) =>
    /(?:bị chặn|không thể tiếp tục|cần bạn (?:xác nhận|cung cấp|quyết định)|^blocked\b|\b(?:cannot|can't) proceed\b|\bwaiting for your\b)/i.test(
      line,
    ),
  );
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
  const tail = entries.at(-1);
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
    blocker: excerpt(blocker || failure),
    warning: excerpt(warning),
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
  };
}

export type Timeline = Awaited<ReturnType<typeof readTimeline>>;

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
            : d?.report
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
  const at = d?.at && d.at > a.lastActivityAt ? d.at : a.lastActivityAt;
  // The timeline version uses the filtered activity's epoch and tail sequence.
  const checkpoint = [d?.version, state, background];
  return {
    state,
    status: a.status,
    native,
    warning,
    at,
    background,
    summary:
      summary ||
      (running ? "Chờ cập nhật từ agent." : "Chưa thấy kết luận của agent."),
    checkpointVersion: JSON.stringify(checkpoint),
    version: JSON.stringify([...checkpoint, a.lastActivityAt]),
    canSend:
      !!data &&
      !data.details.error &&
      !native &&
      !running &&
      a.status === "idle" &&
      data.status === "idle",
  };
}
export type Signal = ReturnType<typeof describe> & { report?: AgentReport };

export function applyReport(local: Signal, id: string, report: AgentReport): Signal {
  if (local.native || local.status !== "idle" || local.state === "running") return local;
  const decision = report.decisionNeeded?.trim();
  const urgent = needsInput(local.state);
  const state = urgent ? local.state : decision ? "question" : report.hasBlockers ? "blocked" : local.state;
  return {
    ...local,
    report,
    state,
    summary: urgent ? local.summary : decision || (report.hasBlockers ? report.blockers : report.progress),
    warning: [local.warning, report.hasRemaining && report.remaining].filter(Boolean).join("\n\n"),
    version: JSON.stringify([local.version, id]),
  };
}

export function warningVisible(
  key: string,
  signal: Signal,
  dismissed: Record<string, string>,
) {
  return !!signal.warning && dismissed[key] !== signal.version;
}

export function recommendationEligible(
  key: string,
  signal: Signal,
  dismissed: Record<string, string>,
) {
  return !signal.warning || warningVisible(key, signal, dismissed);
}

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

export function compareSignals(a: Signal, b: Signal) {
  return (
    priority.indexOf(a.state) - priority.indexOf(b.state) ||
    (needsInput(a.state)
      ? Date.parse(a.at) - Date.parse(b.at)
      : Date.parse(b.at) - Date.parse(a.at))
  );
}

export function recommend(rows: Signal[]) {
  const oldest = rows
    .filter((r) => needsInput(r.state))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  return (
    oldest ??
    rows.find((r) => r.warning) ??
    rows.find((r) => r.state === "running") ??
    rows.find((r) => r.state === "idle" && !r.report)
  );
}

export function action(signal: Signal) {
  if (!signal.canSend) return null;
  const report = signal.report;
  if (signal.state === "question" && report?.decisionNeeded?.trim() === signal.summary)
    return {
      label: "Làm rõ",
      draft: "Trước khi tôi quyết định, hãy so sánh các lựa chọn cho câu hỏi vừa nêu, đề xuất một phương án và giải thích rủi ro. Chưa thực hiện thay đổi.",
    };
  if (report && signal.state === "blocked" && report.hasBlockers)
    return {
      label: "Gỡ vướng",
      draft: "Về trở ngại bạn vừa báo, hãy nêu các cách xử lý, phương án đề xuất và điều cần tôi quyết định. Chưa thực hiện thay đổi.",
    };
  if (needsInput(signal.state)) return { label: "Trả lời", draft: "" };
  if (report?.hasRemaining && signal.warning)
    return {
      label: "Xác minh",
      draft: "Đối chiếu từng việc còn lại trong báo cáo vừa rồi với yêu cầu ban đầu. Nêu bằng chứng cho từng mục và chỉ ra phần chưa xác minh được. Chưa sửa thêm.",
    };
  if (signal.warning)
    return {
      label: "Xác minh",
      draft:
        "Kiểm tra lại phần còn thiếu hoặc có lỗi trong yêu cầu gần nhất. Báo bằng chứng và phần chưa thể xác minh.",
    };
  if (signal.state === "done" || report)
    return {
      label: "Rà soát",
      draft:
        "Rà soát kết quả vừa báo so với yêu cầu ban đầu. Nêu lỗi và phần chưa kiểm chứng, chưa sửa thêm.",
    };
  return {
    label: "Tiếp tục",
    draft:
      "Tiếp tục yêu cầu gần nhất trong phạm vi đã thống nhất. Báo kết quả, bằng chứng và phần còn vướng.",
  };
}

export async function sendReply(
  handle: TimelineHandle & Pick<Handle, "send">,
  version: string,
  input: string,
) {
  const text = input.trim();
  if (!text) throw new Error("Nhập phản hồi trước khi gửi.");
  const current = await readTimeline(handle);
  if (
    current.details.version !== version ||
    current.status !== "idle" ||
    current.busy ||
    current.permission ||
    current.details.native ||
    current.details.error
  ) {
    throw new Error("Phiên đã thay đổi. Hãy xem lại trước khi gửi.");
  }
  await handle.send(text, { activeTurnBehavior: "queue" });
}
