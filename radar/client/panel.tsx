import {
  useAgents,
  useWorkspaces,
  useHosts,
  usePaseo,
  useSettings,
  type AgentRef,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { ScopePicker } from "./filters";
import {
  filterSessions,
  isBotSession,
  isBotWorkspace,
  scopeOptions,
  type SessionScope,
} from "./scope";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { preferences } from "./preferences";
import { SessionWatcher, type Session } from "./session";
import {
  action,
  changedSince,
  compareSignals,
  describe,
  badges,
  statusLabels,
  statusChange,
  needsInput,
  recommend,
  recommendationEligible,
  sendReply,
  warningVisible,
  makeReportRequest,
  parseReport,
  applyReport,
  reportIsStale,
  type AgentReport,
  reportFailureStatus,
  canAskReport,
  stripRemoteImages,
  previewText,
  pruneRecords,
  reportTimedOut,
  type Signal,
} from "./radar";

type Theme = PluginWorkspacePanelProps["theme"];
type Tab = "inbox" | "warnings" | "sessions" | "changes";
type Row = Session & {
  signal: Signal;
  warning: boolean;
  agentReport?: {
    report?: AgentReport;
    id: string;
    prompt: string;
    epoch: string;
    requestedAt: string;
    status: "initializing" | "running" | "idle" | "error" | "closed";
    activitySeq: number;
    receivedAt: string;
    pending: boolean;
    failed: boolean;
  };
  reportStale: boolean;
};
function reportFailureMessage(
  status: NonNullable<Row["agentReport"]>["status"],
) {
  if (status === "error") return "Báo cáo lỗi: phiên gặp lỗi.";
  if (status === "closed") return "Báo cáo lỗi: phiên đã đóng.";
  return "Không nhận được báo cáo hợp lệ. Bạn có thể hỏi lại.";
}

type Draft = {
  key: string;
  version: string;
  text: string;
  report?: boolean;
  requestId?: string;
};

const REPORT_PROMPT = `Hãy báo cáo ngắn gọn bằng tiếng Việt để cập nhật Radar. Chỉ báo cáo, không thực hiện thêm công việc và không yêu cầu quyền. Bao gồm: tất cả yêu cầu người dùng còn hiệu lực, kể cả yêu cầu đã đổi phạm vi hoặc bị hủy; thay đổi đã làm và tiến độ kèm bằng chứng cụ thể; việc còn lại; quyết định hoặc trở ngại; thay đổi gần đây kể từ lần báo cáo trước nếu xác định được; bước tiếp theo và lý do. Chỉ mô tả công việc gốc, bỏ qua các lượt hỏi báo cáo của Radar. Viết mỗi mục trong 1–2 câu, ưu tiên kết quả cụ thể. Trong report, thêm trường decisionNeeded là câu hỏi cần người dùng quyết định ngay, để chuỗi rỗng nếu không có. nextStep phải đề xuất bước tiếp theo của công việc gốc và lý do. Nếu thiếu dữ liệu, ghi rõ thay vì suy đoán.`;

function Button({
  theme,
  children,
  onPress,
  accent = false,
  disabled = false,
  selected,
}: {
  theme: Theme;
  children: ReactNode;
  onPress: () => void;
  accent?: boolean;
  disabled?: boolean;
  selected?: boolean;
}) {
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole={selected === undefined ? "button" : "tab"}
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 36,
        justifyContent: "center",
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: 6,
        backgroundColor: accent ? c.accent : c.surface2,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          fontSize: 12,
          color: accent ? c.accentForeground : c.foreground,
          fontWeight: accent ? "600" : "400",
        }}
      >
        {children}
      </Text>
    </Pressable>
  );
}

function ReadingSection({
  theme,
  label,
  text,
}: {
  theme: Theme;
  label: string;
  text: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const c = theme.colors;
  const long = text.length > 200 || text.split("\n", 5).length > 4;
  return (
    <View style={{ gap: 5, minWidth: 0 }}>
      <Text
        style={{ fontSize: 13, fontWeight: "600", color: c.foregroundMuted }}
      >
        {label}
      </Text>
      {long && !expanded ? (
        <Text
          selectable
          numberOfLines={4}
          style={{ color: c.foreground, fontSize: 14, lineHeight: 21 }}
        >
          {previewText(text).slice(0, 200).trimEnd()}
          {text.length > 200 ? "…" : ""}
        </Text>
      ) : (
        <Markdown>{stripRemoteImages(text)}</Markdown>
      )}
      {long && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${expanded ? "Thu gọn" : "Xem thêm"} · ${label}`}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={{ alignSelf: "flex-start", paddingVertical: 5 }}
        >
          <Text
            style={{ fontSize: 13, fontWeight: "600", color: c.foreground }}
          >
            {expanded ? "Thu gọn" : "Xem thêm"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const badgeLabels = {
  ...statusLabels,
  question: "Đang hỏi",
  permission: "Chờ quyền",
  blocked: "Bị chặn",
  verify: "Cần xác minh",
};
const statusStyle: Record<
  keyof typeof badgeLabels,
  { icon: string; tone: keyof Theme["colors"] }
> = {
  question: { icon: "MessageCircleQuestion", tone: "statusWarning" },
  permission: { icon: "ShieldAlert", tone: "statusWarning" },
  blocked: { icon: "CircleAlert", tone: "statusDanger" },
  initializing: { icon: "Loader", tone: "statusWarning" },
  error: { icon: "CircleX", tone: "statusDanger" },
  closed: { icon: "Circle", tone: "foregroundMuted" },
  verify: { icon: "Search", tone: "statusWarning" },
  running: { icon: "Activity", tone: "statusSuccess" },
  idle: { icon: "Circle", tone: "foregroundMuted" },
};

function StatusBadge({
  theme,
  state,
}: {
  theme: Theme;
  state: keyof typeof badgeLabels;
}) {
  const { icon, tone } = statusStyle[state];
  const color = theme.colors[tone];
  return (
    <View
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: color,
        backgroundColor: theme.colors.surface1,
      }}
    >
      <Icon name={icon} size={13} color={color} />
      <Text style={{ color, fontWeight: "600", fontSize: 11 }}>
        {badgeLabels[state]}
      </Text>
    </View>
  );
}

function SessionBadges({ theme, row }: { theme: Theme; row: Row }) {
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
      }}
    >
      {badges(row.agent.status, row.signal.state, row.warning).map((state) => (
        <StatusBadge key={state} theme={theme} state={state} />
      ))}
    </View>
  );
}

function SessionPath({ theme, row }: { theme: Theme; row: Row }) {
  const color = theme.colors.foregroundMuted;
  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Icon name="FolderGit2" size={12} color={color} />
        <Text numberOfLines={1} style={{ fontSize: 12, color, flex: 1 }}>
          {row.project}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Icon name="Folder" size={12} color={color} />
        <Text numberOfLines={1} style={{ fontSize: 12, color, flex: 1 }}>
          {row.workspace} · {row.agent.provider}
        </Text>
      </View>
    </View>
  );
}

function title(row: Row) {
  return (
    row.agent.title ||
    row.agent.cwd.split("/").filter(Boolean).at(-1) ||
    row.agent.provider
  );
}

function reason(signal: Signal) {
  if (signal.native) return "Agent đang chờ bạn xử lý yêu cầu trong Paseo.";
  if (needsInput(signal.state))
    return "Phiên cần phản hồi hoặc đang gặp trở ngại.";
  if (signal.warning) return "Có bằng chứng cần xem lại trước khi kết luận.";
  if (signal.state === "running") return "Theo dõi phiên đang hoạt động.";
  return "Xem lại phản hồi gần nhất của phiên.";
}

function timeLabel(at: string) {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("vi-VN");
}

export function Radar({ theme, navigation }: PluginWorkspacePanelProps) {
  function openAgent(ref: AgentRef) {
    if (!navigation) {
      setError("Paseo không hỗ trợ mở phiên từ panel này.");
      return;
    }
    navigation.openAgent({ agentId: ref.id, serverId: ref.hostId });
  }

  const paseo = usePaseo();
  const refs = useAgents({ where: (agent) => !isBotSession(agent) });
  const hosts = useHosts();
  const settings = useSettings(preferences);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [tab, setTab] = useState<Tab>("inbox");
  const [scope, setScope] = useState<SessionScope>({
    projectKey: null,
    workspaceKey: null,
  });
  const [picker, setPicker] = useState(false);
  const [openPicker, setOpenPicker] = useState<"project" | "workspace" | null>(
    null,
  );
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const reportSaveAttempts = useRef(new Set<string>());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [locallyStopped, setLocallyStopped] = useState<Record<string, boolean>>(
    {},
  );
  const [localDismissed, setLocalDismissed] = useState<Record<string, string>>(
    {},
  );
  const publish = useCallback((key: string, session: Session | null) => {
    setSessions((previous) => {
      if (session) return { ...previous, [key]: session };
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const c = theme.colors;
  const muted = { color: c.foregroundMuted, fontSize: 12, lineHeight: 17 };
  const normal = { color: c.foreground, fontSize: 13, lineHeight: 19 };
  const controls = {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    gap: 6,
  };
  const stored = settings.status === "ready" ? settings.values : null;
  const reports = stored?.reports ?? {};
  const dismissed = { ...stored?.dismissed, ...localDismissed };
  const allRows: Row[] = refs
    .flatMap((ref) => {
      const session = sessions[ref.key];
      if (!session) return [];
      const localSignal = describe(session.agent, session.data);
      const savedReport = reports[ref.key];
      const agentReport =
        savedReport?.pending && locallyStopped[ref.key]
          ? { ...savedReport, pending: false, failed: true }
          : savedReport;
      const latestSeq = session.data?.entries.at(-1)?.seqEnd ?? 0;
      const reportStale =
        !!agentReport?.report &&
        (!session.data ||
          !!session.error ||
          agentReport.epoch !== session.data.details.epoch ||
          agentReport.status !== session.agent.status ||
          reportIsStale(agentReport, latestSeq));
      const signal =
        !reportStale && agentReport?.report
          ? applyReport(localSignal, agentReport.id, agentReport.report)
          : localSignal;
      return [
        {
          ...session,
          signal,
          warning: warningVisible(ref.key, signal, dismissed),
          agentReport,
          reportStale,
        },
      ];
    })
    .sort((a, b) => compareSignals(a.signal, b.signal));

  const projectGroups = useWorkspaces({
    where: (workspace) => !isBotWorkspace(workspace.directory),
    groupBy: (workspace) =>
      workspace.project
        ? {
            key: workspace.project.key,
            title:
              workspace.projectDisplayName ||
              workspace.projectRootPath ||
              undefined,
          }
        : [],
  });
  const options = scopeOptions(
    projectGroups,
    allRows,
    scope.projectKey,
    (hostId) => hosts.find((host) => host.serverId === hostId)?.label || hostId,
  );
  const expired =
    (scope.projectKey !== null &&
      !options.projects.some((option) => option.key === scope.projectKey)) ||
    (scope.workspaceKey !== null &&
      !options.workspaces.some((option) => option.key === scope.workspaceKey));
  useEffect(() => {
    if (expired) setScope({ projectKey: null, workspaceKey: null });
  }, [expired]);
  const rows = filterSessions(allRows, scope);
  useEffect(() => {
    if (settings.status !== "ready" || settings.saving) return;
    let next = { ...settings.values.reports };
    let changed = false;
    for (const row of allRows) {
      const pending = next[row.agent.ref.key];
      if (!pending?.pending) continue;
      const failure = reportFailureStatus(row.agent.status, row.data?.status);
      if (failure) {
        next[row.agent.ref.key] = {
          ...pending,
          status: failure,
          pending: false,
          failed: true,
        };
        changed = true;
        continue;
      }
      if (reportTimedOut(pending)) {
        next[row.agent.ref.key] = { ...pending, pending: false, failed: true };
        changed = true;
        continue;
      }
      if (!row.data) continue;
      const timelineEntries = row.data.entries;
      if ((timelineEntries.at(-1)?.seqEnd ?? 0) <= pending.activitySeq)
        continue;
      if (pending.epoch !== row.data.details.epoch) {
        next = {
          ...next,
          [row.agent.ref.key]: { ...pending, pending: false, failed: true },
        };
        changed = true;
        continue;
      }
      if (row.data.busy || row.agent.status !== "idle") continue;
      const expectedPrompt = makeReportRequest(pending.prompt, pending.id);
      const requestIndex = timelineEntries.findIndex(
        (entry) =>
          entry.item.type === "user_message" &&
          entry.item.text === expectedPrompt,
      );
      if (requestIndex < 0) {
        next = {
          ...next,
          [row.agent.ref.key]: { ...pending, pending: false, failed: true },
        };
        changed = true;
        continue;
      }
      const following = timelineEntries.slice(requestIndex + 1);
      const nextUser = following.findIndex(
        (entry) => entry.item.type === "user_message",
      );
      const responseTurn =
        nextUser < 0 ? following : following.slice(0, nextUser);
      const matched = responseTurn.findLast(
        (entry) => entry.item.type === "assistant_message",
      );
      if (!matched || matched.item.type !== "assistant_message") continue;
      const report = parseReport(matched.item.text, pending.id);
      if (!report) {
        next = {
          ...next,
          [row.agent.ref.key]: { ...pending, pending: false, failed: true },
        };
        changed = true;
        continue;
      }
      next = {
        ...next,
        [row.agent.ref.key]: {
          ...pending,
          report,
          pending: false,
          failed: false,
          receivedAt: new Date().toISOString(),
          activitySeq: matched.seqEnd ?? 0,
        },
      };
      changed = true;
    }
    if (changed) {
      next = pruneRecords(
        next,
        200,
        (value) => value.receivedAt || value.requestedAt || "",
      );
      const key = Object.entries(next).find(
        ([sessionKey, value]) => value !== settings.values.reports[sessionKey],
      )?.[1].id;
      if (key && !reportSaveAttempts.current.has(key)) {
        reportSaveAttempts.current.add(key);
        void settings
          .save({ ...settings.values, reports: next }, settings.revision)
          .then((saved) => {
            if (saved === false) reportSaveAttempts.current.delete(key);
          })
          .catch(() => reportSaveAttempts.current.delete(key));
      }
    }
  }, [allRows, settings]);
  const inbox = rows.filter((row) => needsInput(row.signal.state));
  const warnings = rows.filter((row) => row.warning);
  const changes = stored
    ? rows
        .filter(
          (row) =>
            row.data &&
            changedSince(row.agent.ref.key, row.signal, stored.seen),
        )
        .sort((a, b) => Date.parse(b.signal.at) - Date.parse(a.signal.at))
    : [];
  const eligible = rows
    .filter((row) => !row.error && !row.loading)
    .map((row) => {
      return { row, signal: row.signal };
    })
    .filter(({ row, signal }) =>
      recommendationEligible(row.agent.ref.key, signal, dismissed),
    );
  const bestSignal = recommend(eligible.map(({ signal }) => signal));
  const best = eligible.find(({ signal }) => signal === bestSignal)?.row;
  const current = rows.find((row) => row.agent.ref.key === selected);
  const draft = selected ? (drafts[selected] ?? null) : null;
  const visible =
    tab === "inbox"
      ? inbox
      : tab === "warnings"
        ? warnings
        : tab === "changes"
          ? changes
          : rows;
  const orderedVisible =
    best && visible.some((row) => row.agent.ref.key === best.agent.ref.key)
      ? [
          best,
          ...visible.filter((row) => row.agent.ref.key !== best.agent.ref.key),
        ]
      : visible;
  const loading =
    allRows.length < refs.length || rows.some((row) => row.loading);

  function switchTab(next: Tab) {
    if (sendingRef.current) return;
    setTab(next);
    setSelected(null);
    setError("");
  }

  function selectScope(next: SessionScope) {
    if (sendingRef.current) return;
    setScope(next);
    setPicker(false);
    setSelected(null);
    setError("");
  }

  function openMemory(row: Row, prepare = false) {
    if (sendingRef.current) return;
    setSourceId(null);
    setSelected(row.agent.ref.key);
    setError("");
    setNotice("");
    const next =
      prepare && row.data
        ? action({
            ...row.signal,
            warning: row.warning ? row.signal.warning : "",
          })
        : null;
    if (prepare && next && row.data && !drafts[row.agent.ref.key]) {
      const version = row.data.details.version;
      setDrafts((previous) => ({
        ...previous,
        [row.agent.ref.key]: {
          key: row.agent.ref.key,
          version,
          text: next.draft,
        },
      }));
    }
  }

  function askAgent(row: Row) {
    if (
      settings.status !== "ready" ||
      settings.saving ||
      !row.data ||
      row.error ||
      row.loading ||
      !canAskReport(row.signal)
    )
      return;
    setSourceId(null);
    setSelected(row.agent.ref.key);
    setError("");
    setNotice("");
    setLocallyStopped((previous) => ({
      ...previous,
      [row.agent.ref.key]: false,
    }));
    if (drafts[row.agent.ref.key]) return;
    const version = row.data.details.version;
    setDrafts((previous) => ({
      ...previous,
      [row.agent.ref.key]: {
        key: row.agent.ref.key,
        version,
        text: `${REPORT_PROMPT}${
          stored?.seen[row.agent.ref.key]?.at
            ? `\n\nBáo cáo hoạt động kể từ mốc đã xem: ${stored.seen[row.agent.ref.key].at}.`
            : ""
        }`,
        report: true,
        requestId: `rr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      },
    }));
  }

  async function stopWaiting(row: Row) {
    if (!row.agentReport?.pending) return;
    setLocallyStopped((previous) => ({
      ...previous,
      [row.agent.ref.key]: true,
    }));
    if (settings.status !== "ready" || settings.saving) return;
    await settings.save(
      {
        ...settings.values,
        reports: {
          ...settings.values.reports,
          [row.agent.ref.key]: {
            ...row.agentReport,
            pending: false,
            failed: true,
          },
        },
      },
      settings.revision,
    );
  }

  async function dismiss(row: Row) {
    const key = row.agent.ref.key;
    const version = row.signal.version;
    const next = pruneRecords({ ...dismissed, [key]: version }, 200, () => "");
    setLocalDismissed((previous) => ({
      ...previous,
      [key]: version,
    }));
    if (settings.status === "ready" && !settings.saving) {
      await settings.save(
        { ...settings.values, dismissed: next },
        settings.revision,
      );
    }
  }

  async function markSeen() {
    if (settings.status !== "ready" || settings.saving) return;
    const seen = { ...settings.values.seen };
    for (const row of changes) {
      seen[row.agent.ref.key] = {
        version: row.signal.checkpointVersion,
        state: row.signal.state,
        status: row.agent.status,
        at: row.data?.details.at ?? row.signal.at,
      };
    }
    await settings.save(
      {
        seen: pruneRecords(seen, 200, (value) => value.at || ""),
        dismissed: pruneRecords(dismissed, 200, () => ""),
        reports: pruneRecords(
          settings.values.reports,
          200,
          (value) => value.receivedAt || value.requestedAt || "",
        ),
      },
      settings.revision,
    );
  }

  async function clearReportFailure(row: Row) {
    if (!row.agentReport?.failed) return;
    if (settings.status !== "ready" || settings.saving) return;
    await settings.save(
      {
        ...settings.values,
        reports: {
          ...settings.values.reports,
          [row.agent.ref.key]: { ...row.agentReport, failed: false },
        },
      },
      settings.revision,
    );
  }

  async function confirmSend() {
    if (
      !current ||
      !draft ||
      draft.key !== current.agent.ref.key ||
      !current.signal.canSend ||
      draft.version !== current.data?.details.version ||
      !draft.text.trim() ||
      (draft.report && (settings.status !== "ready" || settings.saving)) ||
      sendingRef.current
    )
      return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    const reportRequest =
      draft.report && draft.requestId && current
        ? {
            id: draft.requestId,
            prompt: draft.text,
            epoch: current.data?.details.epoch ?? "",
            requestedAt: new Date().toISOString(),
            status: current.agent.status,
            pending: true,
            failed: false,
            activitySeq: current.data?.entries.at(-1)?.seqEnd ?? 0,
            receivedAt: "",
          }
        : null;
    try {
      const outgoing =
        draft.report && draft.requestId
          ? makeReportRequest(draft.text, draft.requestId)
          : draft.text;
      if (draft.report && draft.requestId && settings.status === "ready") {
        const persisted = await settings.save(
          {
            ...settings.values,
            reports: {
              ...settings.values.reports,
              [current.agent.ref.key]: reportRequest!,
            },
          },
          settings.revision,
        );
        if (!persisted) {
          throw new Error(
            "Chưa lưu được mã yêu cầu. Chưa gửi tin; hãy tải lại trạng thái rồi thử lại.",
          );
        }
      }
      await sendReply(
        paseo.agents.ref(current.agent.ref),
        draft.version,
        outgoing,
      );
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[current.agent.ref.key];
        return next;
      });
      setNotice("Đã gửi phản hồi vào phiên.");
    } catch (e) {
      if (reportRequest && current && settings.status === "ready") {
        try {
          await settings.save(
            {
              ...settings.values,
              reports: {
                ...settings.values.reports,
                [current.agent.ref.key]: {
                  ...reportRequest,
                  pending: false,
                  failed: true,
                },
              },
            },
            settings.revision,
          );
        } catch {
          setLocallyStopped((previous) => ({
            ...previous,
            [current.agent.ref.key]: true,
          }));
        }
      }
      setError(e instanceof Error ? e.message : "Gửi phản hồi thất bại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  function card(row: Row) {
    const { agent, signal } = row;
    const previous = stored?.seen[agent.ref.key];
    const prioritized = best?.agent.ref.key === agent.ref.key;
    const quota =
      /you(?:’|'|\s)ve hit your usage limit/i.test(signal.summary) ||
      /(?:hết hạn mức|đã chạm hạn mức|vượt quá hạn mức)/i.test(signal.summary);
    const retry =
      signal.summary.match(/(?:try again|resets?)\s+(?:at\s+)?([^.!\n]+)/i)?.[1] ??
      signal.summary.match(/thử lại(?:\s+(?:lúc|vào lúc))?\s+([^.!\n]+)/i)?.[1];
    const summary = quota
      ? `Hết hạn mức${retry ? ` · Thử lại lúc ${retry}` : ""}`
      : signal.summary;
    const important =
      tab === "inbox" && signal.report?.hasBlockers
        ? signal.report.blockers
        : tab === "warnings"
          ? signal.warning
          : tab === "changes" && signal.report
            ? previous
              ? signal.report.recentChanges
              : signal.report.changes
            : summary;
    return (
      <View
        key={agent.ref.key}
        style={{
          paddingVertical: 12,
          paddingHorizontal: 12,
          gap: 4,
          borderBottomWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 8,
            alignItems: "center",
          }}
        >
          {prioritized && (
            <Text
              numberOfLines={2}
              style={{
                color: c.statusWarning,
                fontSize: 11,
                fontWeight: "700",
                flexShrink: 1,
              }}
            >
              Ưu tiên · {signal.report?.nextStep || reason(signal)}
            </Text>
          )}
          {row.loading && (
            <ActivityIndicator size="small" color={c.foregroundMuted} />
          )}
        </View>
        <Pressable accessibilityRole="button" onPress={() => openMemory(row)}>
          <Text numberOfLines={1} style={{ ...normal, fontWeight: "700" }}>
            {title(row)}
          </Text>
          <Text numberOfLines={1} style={muted}>
            {row.project} › {row.workspace}
          </Text>
        </Pressable>
        {!!row.error && (
          <Text numberOfLines={1} style={{ ...muted, color: c.statusWarning }}>
            {row.error}
          </Text>
        )}
        <Text numberOfLines={2} style={normal}>
          {important || summary}
        </Text>
        {tab === "changes" && (
          <Text style={muted}>
            {previous
              ? statusChange(previous.status, agent.status)
              : "Chưa từng đánh dấu đã xem"}{" "}
            · {timeLabel(signal.at)}
          </Text>
        )}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <SessionBadges theme={theme} row={row} />
          <Button
            theme={theme}
            disabled={sending}
            onPress={() => openMemory(row)}
          >
            Chi tiết
          </Button>
        </View>
      </View>
    );
  }

  const currentReport = current?.agentReport?.report;
  const update = current?.signal.report;
  const reportId = current?.agentReport?.id;
  const showSource = !!currentReport && reportId === sourceId;
  const currentAction = current
    ? action({
        ...current.signal,
        warning: current.warning ? current.signal.warning : "",
      })
    : null;
  const draftStale =
    !!draft &&
    (!current?.signal.canSend ||
      current.data?.details.version !== draft.version);
  const draftStaleReason = !current
    ? "Phiên đích không còn khả dụng."
    : current.error || !current.data
      ? "Không đọc được phiên; chưa thể gửi an toàn."
      : current.signal.native
        ? "Phiên đang có câu hỏi hoặc yêu cầu quyền; hãy xử lý bằng điều khiển Paseo."
        : current.agent.status === "closed"
          ? "Phiên đã đóng; không thể gửi yêu cầu mới."
          : current.signal.state === "running"
            ? "Phiên đang chạy; đợi lượt hiện tại kết thúc rồi mở lại bản nháp."
            : current.data.details.version !== draft?.version
              ? "Timeline đã có hoạt động mới; hãy xem lại rồi mở bản nháp khác."
              : "Trạng thái phiên không cho phép gửi lúc này.";
  return (
    <View style={{ flex: 1, backgroundColor: c.surface0 }}>
      {refs.map((ref) => (
        <SessionWatcher
          key={ref.key}
          reference={ref}
          online={hosts.some(
            (host) => host.serverId === ref.hostId && host.status === "online",
          )}
          publish={publish}
        />
      ))}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
        {(!selected || !current) && (
          <View
            style={{
              padding: 12,
              gap: 9,
              borderBottomWidth: 1,
              borderColor: c.border,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text
                style={{ color: c.foreground, fontSize: 18, fontWeight: "700" }}
              >
                Radar
              </Text>
              <Button
                theme={theme}
                accent={picker}
                onPress={() => setPicker(!picker)}
              >
                Lọc{scope.projectKey || scope.workspaceKey ? " · Đang lọc" : ""}
              </Button>
            </View>
            {picker && (
              <View style={{ gap: 8 }}>
                <ScopePicker
                  theme={theme}
                  label="Project"
                  allLabel="Tất cả project"
                  options={options.projects}
                  value={scope.projectKey}
                  expanded={openPicker === "project"}
                  onToggle={() =>
                    setOpenPicker((current) =>
                      current === "project" ? null : "project",
                    )
                  }
                  onSelect={(projectKey) => {
                    setScope({ projectKey, workspaceKey: null });
                    setOpenPicker(null);
                  }}
                />
                <ScopePicker
                  theme={theme}
                  label="Workspace"
                  allLabel="Tất cả workspace"
                  options={options.workspaces}
                  value={scope.workspaceKey}
                  expanded={openPicker === "workspace"}
                  onToggle={() =>
                    setOpenPicker((current) =>
                      current === "workspace" ? null : "workspace",
                    )
                  }
                  onSelect={(workspaceKey) => {
                    setScope({ ...scope, workspaceKey });
                    setOpenPicker(null);
                  }}
                />
              </View>
            )}
            <View style={{ flexDirection: "row", flexWrap: "nowrap", gap: 3 }}>
              {(
                [
                  ["inbox", `Cần bạn ${inbox.length}`],
                  ["warnings", `Bỏ sót ${warnings.length}`],
                  ["sessions", `Phiên ${rows.length}`],
                  ["changes", `Mới ${changes.length}`],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  theme={theme}
                  accent={tab === key && !selected}
                  selected={tab === key}
                  onPress={() => switchTab(key)}
                >
                  {label}
                </Button>
              ))}
            </View>
          </View>
        )}

        {current ? (
          <View key={current.agent.ref.key} style={{ padding: 12, gap: 14 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <Text style={{ ...normal, fontWeight: "700", flex: 1 }}>
                Tóm tắt phiên · {title(current)}
              </Text>
              <Button
                theme={theme}
                disabled={sending}
                onPress={() => switchTab(tab)}
              >
                Đóng
              </Button>
            </View>
            {update?.decisionNeeded && (
              <ReadingSection
                theme={theme}
                label="Cần quyết định"
                text={update.decisionNeeded}
              />
            )}
            {!!current.error && (
              <Text selectable style={{ ...muted, color: c.statusWarning }}>
                {current.error}
              </Text>
            )}
            <SessionPath theme={theme} row={current} />
            <SessionBadges theme={theme} row={current} />
            <View style={controls}>
              <Button
                theme={theme}
                onPress={() => openAgent(current.agent.ref)}
              >
                Mở phiên
              </Button>
              {!draft && (
                <>
                  {current.agentReport?.pending ? (
                    <Button
                      theme={theme}
                      disabled={settings.status !== "ready" || settings.saving}
                      onPress={() => void stopWaiting(current)}
                    >
                      Dừng chờ
                    </Button>
                  ) : (
                    <Button
                      theme={theme}
                      disabled={
                        sending ||
                        settings.status !== "ready" ||
                        !!current.error ||
                        current.loading ||
                        !canAskReport(current.signal)
                      }
                      onPress={() => askAgent(current)}
                    >
                      Hỏi agent
                    </Button>
                  )}
                  {!canAskReport(current.signal) && (
                    <Text style={muted}>
                      {current.signal.native
                        ? "Đang có câu hỏi hoặc yêu cầu quyền trong Paseo; hãy xử lý ở đó trước."
                        : current.signal.state === "question"
                          ? "Phiên đang chờ trả lời câu hỏi; hãy trả lời trước khi yêu cầu báo cáo."
                          : current.signal.state === "running"
                            ? "Phiên đang chạy; chờ lượt hiện tại kết thúc rồi mới hỏi."
                            : current.agent.status === "closed"
                              ? "Phiên đã đóng và không nhận yêu cầu mới."
                              : "Chưa thể gửi yêu cầu ở trạng thái hiện tại."}
                    </Text>
                  )}
                  {current.warning && (
                    <Button
                      theme={theme}
                      disabled={settings.saving}
                      onPress={() => void dismiss(current)}
                    >
                      Bỏ qua
                    </Button>
                  )}
                  {currentAction && (
                    <Button
                      theme={theme}
                      accent
                      onPress={() => openMemory(current, true)}
                    >
                      {currentAction.label}
                    </Button>
                  )}
                </>
              )}
            </View>
            {draft && (
              <>
                <Text style={muted}>
                  {draft.report
                    ? "Yêu cầu báo cáo gửi đến"
                    : "Bản nháp gửi đến"}{" "}
                  {title(current)} · {current.workspace} ·{" "}
                  {hosts.find((host) => host.serverId === current.agent.ref.hostId)
                    ?.label ?? current.agent.ref.hostId}
                </Text>
                <TextInput
                  multiline
                  value={draft.text}
                  editable={!sending}
                  onChangeText={(value) =>
                    setDrafts((previous) => ({
                      ...previous,
                      [current.agent.ref.key]: {
                        ...previous[current.agent.ref.key]!,
                        text: value,
                      },
                    }))
                  }
                  placeholder="Nhập phản hồi…"
                  placeholderTextColor={c.foregroundMuted}
                  style={{
                    ...normal,
                    minHeight: 80,
                    padding: 9,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 6,
                    textAlignVertical: "top",
                  }}
                />
                {draft.report && (
                  <Text style={muted}>
                    Agent chỉ được yêu cầu báo cáo. Radar không chạy lệnh hay tự
                    xử lý nội dung báo cáo. Phiên bận, đang chờ quyền hoặc đang
                    có câu hỏi sẽ bị từ chối.
                  </Text>
                )}
                {draftStale && (
                  <Text style={{ ...muted, color: c.statusWarning }}>
                    {draftStaleReason}
                  </Text>
                )}
                <View style={controls}>
                  <Button
                    theme={theme}
                    accent
                    disabled={sending || draftStale || !draft.text.trim()}
                    onPress={() => void confirmSend()}
                  >
                    {sending ? "Đang gửi…" : "Xác nhận gửi"}
                  </Button>
                  <Button
                    theme={theme}
                    disabled={sending}
                    onPress={() => {
                      setDrafts((previous) => {
                        const next = { ...previous };
                        delete next[current.agent.ref.key];
                        return next;
                      });
                      setError("");
                    }}
                  >
                    Hủy bản nháp
                  </Button>
                </View>
              </>
            )}
            {!!error && (
              <Text style={{ ...muted, color: c.statusDanger }}>{error}</Text>
            )}
            {!!notice && (
              <Text style={{ ...muted, color: c.statusSuccess }}>{notice}</Text>
            )}
            {current.agentReport && currentReport && (
              <View style={controls}>
                <Text style={muted}>
                  {current.reportStale ? "Báo cáo cũ" : "Đã cập nhật từ agent"}{" "}
                  · {timeLabel(current.agentReport.receivedAt)}
                </Text>
                <Button
                  theme={theme}
                  onPress={() =>
                    setSourceId(showSource ? null : (reportId ?? null))
                  }
                >
                  {showSource ? "Về tóm tắt" : "Xem báo cáo gốc"}
                </Button>
              </View>
            )}
            {!showSource && (
              <>
                <ReadingSection
                  theme={theme}
                  label={update ? "Mục tiêu" : "Yêu cầu gần đây"}
                  text={
                    update?.requests ||
                    current.data?.details.goal ||
                    "Chưa thấy yêu cầu trong lịch sử gần đây."
                  }
                />
                <ReadingSection
                  theme={theme}
                  label={update ? "Tiến độ và kết quả" : "Hiện tại"}
                  text={
                    current.error ||
                    update?.progress ||
                    current.data?.details.answer ||
                    current.data?.details.progress ||
                    current.signal.summary
                  }
                />
                {update?.hasRemaining && (
                  <ReadingSection
                    theme={theme}
                    label="Việc còn lại"
                    text={update.remaining}
                  />
                )}
                {update && tab === "changes" && (
                  <ReadingSection
                    theme={theme}
                    label="Thay đổi gần đây"
                    text={
                      stored?.seen[current.agent.ref.key]
                        ? update.recentChanges
                        : update.changes
                    }
                  />
                )}
                {update &&
                  (update.hasRemaining ||
                    update.hasBlockers ||
                    update.decisionNeeded) && (
                    <ReadingSection
                      theme={theme}
                      label="Bước đề xuất"
                      text={update.nextStep}
                    />
                  )}
              </>
            )}
            {current.agentReport?.failed && (
              <View style={controls}>
                <Text style={{ ...muted, color: c.statusWarning }}>
                  {reportFailureMessage(current.agentReport.status)}
                </Text>
                <Button
                  theme={theme}
                  disabled={settings.status !== "ready" || settings.saving}
                  onPress={() => void clearReportFailure(current)}
                >
                  Đóng thông báo
                </Button>
              </View>
            )}
            {showSource && current.agentReport && currentReport && (
              <View
                key={current.agentReport.id}
                style={{
                  padding: 12,
                  borderRadius: 6,
                  backgroundColor: c.surface1,
                  gap: 14,
                }}
              >
                <Text style={{ ...normal, fontWeight: "700" }}>
                  Báo cáo agent ·{" "}
                  {current.reportStale
                    ? "Cũ hoặc dữ liệu phiên chưa đọc được"
                    : `Mới · ${timeLabel(current.agentReport.receivedAt)}`}
                </Text>
                {currentReport.decisionNeeded && (
                  <ReadingSection
                    theme={theme}
                    label="Cần quyết định"
                    text={currentReport.decisionNeeded}
                  />
                )}
                {(
                  [
                    ["progress", "Tiến độ và bằng chứng"],
                    ["remaining", "Còn lại"],
                    ["blockers", "Trở ngại"],
                    ["nextStep", "Bước tiếp"],
                    ["changes", "Thay đổi"],
                    ["recentChanges", "Gần đây"],
                    ["decisions", "Quyết định"],
                    ["requests", "Yêu cầu"],
                  ] as const
                ).map(([field, label]) => (
                  <ReadingSection
                    key={field}
                    theme={theme}
                    label={label}
                    text={currentReport[field]}
                  />
                ))}
              </View>
            )}
            {!showSource &&
              (!update ||
                needsInput(current.signal.state) ||
                (current.warning && !update.hasRemaining)) && (
                <ReadingSection
                  theme={theme}
                  label="Phần cần xử lý"
                  text={
                    current.signal.native || needsInput(current.signal.state)
                      ? current.signal.summary
                      : current.warning
                        ? current.signal.warning
                        : current.signal.state === "running"
                          ? "Chờ kết quả từ agent."
                          : current.signal.state === "done"
                            ? "Agent báo xong. Có thể rà soát bằng chứng."
                            : "Không có yêu cầu xử lý nào được phát hiện."
                  }
                />
              )}
          </View>
        ) : (
          <>
            {!!error && (
              <Text style={{ ...muted, color: c.statusDanger }}>{error}</Text>
            )}
            {selected && (
              <Text style={{ ...muted, padding: 12 }}>
                Phiên không còn khả dụng.
              </Text>
            )}
            {tab === "changes" && (
              <View style={{ padding: 12, gap: 6 }}>
                <Text style={{ ...normal, fontWeight: "700" }}>
                  Thay đổi từ lần xem trước
                </Text>
                <Text style={muted}>
                  Các phiên có thay đổi kể từ lần bạn bấm “Đánh dấu đã xem”. Lần
                  đầu sẽ hiện tất cả các phiên đã tải trong bộ lọc hiện tại.
                </Text>
                <Button
                  theme={theme}
                  accent
                  disabled={!changes.length || settings.saving}
                  onPress={() => void markSeen()}
                >
                  Đánh dấu đã xem ({changes.length})
                </Button>
              </View>
            )}
            {settings.status === "error" || settings.status === "invalid" ? (
              <View style={{ padding: 12, gap: 6 }}>
                <Text style={{ ...muted, color: c.statusWarning }}>
                  Không đọc được mốc đã xem. {settings.error}
                </Text>
                <Button theme={theme} onPress={() => void settings.reload()}>
                  Thử lại
                </Button>
              </View>
            ) : null}
            {!!settings.saveError && (
              <Text
                accessibilityRole="alert"
                style={{ ...muted, color: c.statusWarning, padding: 12 }}
              >
                Không lưu được thay đổi. Thử lại thao tác; chi tiết:{" "}
                {settings.saveError}
              </Text>
            )}
            {orderedVisible.map(card)}
            {!visible.length && (
              <Text style={{ ...muted, padding: 16 }}>
                {loading
                  ? "Đang tải phiên…"
                  : tab === "inbox"
                    ? "Không có phiên cần bạn xử lý."
                    : tab === "warnings"
                      ? "Không có cảnh báo chưa xử lý."
                      : tab === "changes"
                        ? stored
                          ? "Không có cập nhật mới."
                          : "Chưa đọc được mốc đã xem."
                        : "Không có phiên khả dụng."}
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
