import type { OpenItem, OpenItemsStore } from "../shared/open-items.ts";
import { previewText, statusLabels, type Group, type Signal } from "./radar";
import type { Session } from "./session";
import type { Colors } from "./ui";

export type Row = Session & {
  signal: Signal;
  group: Group;
  warning: boolean;
  changed: boolean;
  loops: OpenItemsStore | null;
  open: OpenItem[];
  // Open items that wait on the user.
  waiting: number;
};

export type Look = {
  label: string;
  // The label for rows, when the full one is too long.
  short?: string;
  icon: string;
  tone: keyof Colors;
  // Running only through work left after the turn; shown with a quieter spinner.
  background?: boolean;
  // The short reason shown in the list for sessions that need the user or may be stuck.
  reason?: string;
};

export function title(row: Row) {
  return (
    row.agent.title || row.agent.cwd.split("/").filter(Boolean).at(-1) || row.agent.provider
  );
}

// The one look that says what kind of decision this session needs.
// Colored tones are states Paseo confirms, or a silence it measured; guesses from the agent's text stay muted.
export function lookOf(row: Row): Look {
  const { signal, agent } = row;
  if (signal.state === "permission")
    return {
      label: "Chờ bạn cấp quyền",
      icon: "ShieldAlert",
      tone: "statusWarning",
      reason: "Xin quyền",
    };
  if (signal.state === "question" && signal.native)
    return {
      label: "Đang hỏi bạn",
      icon: "MessageCircleQuestion",
      tone: "statusWarning",
      reason: "Đang hỏi",
    };
  if (agent.status === "error")
    return {
      label: "Lỗi",
      icon: "CircleX",
      tone: "statusDanger",
      reason: "Lỗi",
    };
  if (signal.state === "blocked")
    return {
      label: "Bị chặn",
      icon: "OctagonAlert",
      tone: "statusDanger",
      reason: "Bị chặn",
    };
  if (signal.stuck)
    return {
      label: "Có thể kẹt",
      icon: "Hourglass",
      tone: "statusWarning",
      reason: "Có thể kẹt",
    };
  if (signal.state === "running")
    return {
      // The turn ended, but Paseo still reports work the agent left running.
      label: agent.status === "idle" ? "Đang chạy nền" : statusLabels[agent.status],
      icon: "LoaderCircle",
      background: agent.status === "idle",
      tone: agent.status === "idle" ? "foregroundMuted" : "statusSuccess",
    };
  if (agent.status === "closed" && !signal.finished)
    return {
      label: statusLabels.closed,
      icon: "CircleSlash",
      tone: "foregroundMuted",
    };
  if (signal.state === "question")
    return {
      label: "Có thể đang hỏi bạn",
      short: "Có thể hỏi bạn",
      icon: "MessageCircleQuestion",
      tone: "foregroundMuted",
    };
  if (row.warning && !signal.warningInferred)
    return {
      label: "Cần kiểm tra",
      icon: "SearchCheck",
      tone: "statusWarning",
    };
  if (row.warning)
    return {
      label: "Có thể chưa kiểm thử",
      short: "Có thể chưa test",
      icon: "SearchCheck",
      tone: "foregroundMuted",
    };
  if (signal.finished)
    return {
      label: "Xong · chờ bạn xem",
      short: "Xong",
      icon: "CircleCheck",
      tone: "statusSuccess",
    };
  if (signal.state === "done")
    return {
      label: "Có thể đã xong",
      icon: "CircleCheck",
      tone: "foregroundMuted",
    };
  return {
    label: statusLabels.idle,
    icon: "CircleDot",
    tone: "foregroundMuted",
  };
}

// What the user should read first: the request, error or check, otherwise the agent's whole reply.
export function readingOf(row: Row) {
  const { signal } = row;
  // A long reply that only mentions limits is not a quota stop.
  const short = (row.data?.details.answer ?? "").length < 240;
  const quota =
    short &&
    (/you(?:’|'|\s)ve hit your usage limit/i.test(signal.summary) ||
      /(?:hết hạn mức|đã chạm hạn mức|vượt quá hạn mức)/i.test(signal.summary));
  const retry =
    signal.summary.match(/(?:try again|resets?)\s+(?:at\s+)?([^.!\n]+)/i)?.[1] ??
    signal.summary.match(/thử lại(?:\s+(?:lúc|vào lúc))?\s+([^.!\n]+)/i)?.[1];
  if (quota) return `Hết hạn mức${retry ? ` · Thử lại lúc ${retry}` : ""}`;
  if (signal.native || signal.state === "blocked") return signal.summary;
  if (row.warning && !signal.warningInferred) return signal.warning;
  if (signal.state === "running") return signal.summary;
  return row.data?.details.answer || signal.summary;
}

export const previewOf = (row: Row) => row.signal.stuck || previewText(readingOf(row));

export function blockedReason(row: Row) {
  if (row.error || !row.data) return "Không đọc được phiên nên chưa thể gửi.";
  if (row.signal.native) return "Câu hỏi hoặc yêu cầu quyền này được xử lý trong phiên Paseo.";
  if (row.agent.status === "closed") return "Phiên đã đóng, không nhận tin mới.";
  return "Trạng thái phiên chưa cho phép gửi.";
}
