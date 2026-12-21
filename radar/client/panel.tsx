import {
  useAgents,
  useHosts,
  usePaseo,
  useSettings,
  type AgentRef,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, Markdown, useToast } from "@getpaseo/plugin/client/ui";
import {
  groupByProject,
  isBotSession,
} from "./scope";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { preferences } from "./preferences";
import {
  GIVE_HEAD,
  OPEN_ITEMS_KEY,
  cancelScan,
  closeByUser,
  closedItems,
  giveLine,
  markGiven,
  openItems,
  readStore,
  requestScan,
  scanPending,
  scanPrompt,
  toJson,
  type ItemKind,
  type OpenItem,
  type OpenItemsStore,
} from "../shared/open-items.ts";
import { SessionWatcher, type Session } from "./session";
import {
  changedSince,
  compareSignals,
  describe,
  statusChange,
  statusLabels,
  needsInput,
  recommend,
  sendReply,
  stripRemoteImages,
  previewText,
  pruneRecords,
  type Signal,
} from "./radar";

type Theme = PluginWorkspacePanelProps["theme"];
type Colors = Theme["colors"];
type Row = Session & {
  signal: Signal;
  warning: boolean;
  changed: boolean;
  loops: OpenItemsStore | null;
  open: OpenItem[];
};

type Draft = {
  key: string;
  version: string;
  text: string;
};

// Type scale: 16 panel title, 14 row title and reading body, 13 row text, 12 meta, 11 chips.
const hoverOf = (state: { pressed: boolean }) =>
  state.pressed || !!(state as { hovered?: boolean }).hovered;

function Button({
  theme,
  children,
  onPress,
  variant = "secondary",
  disabled = false,
  label,
  icon,
}: {
  theme: Theme;
  children: ReactNode;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  label?: string;
  icon?: string;
}) {
  const c = theme.colors;
  const color =
    variant === "primary"
      ? c.accentForeground
      : variant === "ghost"
        ? c.foregroundMuted
        : c.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        minHeight: 32,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: variant === "ghost" ? 6 : 12,
        borderRadius: 6,
        backgroundColor:
          variant === "primary"
            ? c.accent
            : variant === "secondary" || hoverOf(state)
              ? c.surface2
              : "transparent",
        opacity: disabled ? 0.45 : hoverOf(state) && variant === "primary" ? 0.88 : 1,
      })}
    >
      {!!icon && <Icon name={icon} size={14} color={color} />}
      <Text
        style={{
          fontSize: 13,
          fontWeight: variant === "primary" ? "600" : "500",
          color,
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
    <View style={{ gap: 4, minWidth: 0 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 12, fontWeight: "600", color: c.foregroundMuted }}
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
          style={{ alignSelf: "flex-start", minHeight: 32, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: c.accent }}>
            {expanded ? "Thu gọn" : "Xem thêm"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

type Motion = "spin" | "pulse" | null;
type Level = "urgent" | "active" | "review" | null;
const levelStyle = {
  urgent: { borderWidth: 2, border: 1, fill: 0.14, pill: 0.3, pillBorder: true },
  active: { borderWidth: 1, border: 0.55, fill: 0.06, pill: 0.16, pillBorder: false },
  review: { borderWidth: 1, border: 0.3, fill: 0, pill: 0.12, pillBorder: false },
} as const;
type Look = {
  label: string;
  heading: string;
  icon: string;
  tone: keyof Colors;
  motion: Motion;
  // Only states Paseo confirms are prominent.
  // urgent: the agent waits on you (strong border, filled card, pulsing).
  // active: work in progress (medium, spinning). review: look when free (light, static).
  level: Level;
  prominent: boolean;
  // A guess from the agent's prose, shown as a muted hint.
  guess: boolean;
};

// Adds transparency to a theme color; unknown formats fall back to null.
function tint(color: string, alpha: number) {
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((digit) => digit + digit)
            .join("")
        : hex;
    const value = Number.parseInt(full, 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
  }
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  return null;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => active && setReduced(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener?.(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  return reduced;
}

function StatusIcon({
  name,
  color,
  motion,
  size = 12,
}: {
  name: string;
  color: string;
  motion: Motion;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;
  const animate = !!motion && !reduced;
  useEffect(() => {
    if (!animate) return;
    const loop = Animated.loop(
      motion === "spin"
        ? Animated.timing(value, {
            toValue: 1,
            duration: 1400,
            easing: Easing.linear,
            useNativeDriver: false,
          })
        : Animated.sequence([
            Animated.timing(value, {
              toValue: 1,
              duration: 650,
              easing: Easing.out(Easing.quad),
              useNativeDriver: false,
            }),
            Animated.timing(value, {
              toValue: 0,
              duration: 650,
              easing: Easing.in(Easing.quad),
              useNativeDriver: false,
            }),
          ]),
    );
    loop.start();
    return () => {
      loop.stop();
      value.setValue(0);
    };
  }, [animate, motion, value]);
  const style = !animate
    ? undefined
    : motion === "spin"
      ? {
          transform: [
            {
              rotate: value.interpolate({
                inputRange: [0, 1],
                outputRange: ["0deg", "360deg"],
              }),
            },
          ],
        }
      : {
          opacity: value.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }),
          transform: [
            { scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) },
          ],
        };
  return (
    <Animated.View style={style}>
      <Icon name={name} size={size} color={color} />
    </Animated.View>
  );
}

function StatusPill({ theme, look }: { theme: Theme; look: Look }) {
  const color = theme.colors[look.tone];
  const level = levelStyle[look.level ?? "review"];
  const urgent = look.level === "urgent";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 5,
        paddingHorizontal: urgent ? 9 : 8,
        paddingVertical: urgent ? 4 : 2,
        borderRadius: 999,
        borderWidth: level.pillBorder ? 1 : 0,
        borderColor: color,
        backgroundColor: tint(color, level.pill) ?? theme.colors.surface2,
      }}
    >
      <StatusIcon
        name={look.icon}
        color={color}
        motion={look.motion}
        size={urgent ? 14 : 12}
      />
      <Text
        style={{
          color,
          fontSize: urgent ? 13 : 12,
          fontWeight: urgent ? "800" : look.level === "review" ? "600" : "700",
        }}
      >
        {look.label}
      </Text>
    </View>
  );
}

const kindLook: Record<ItemKind, { label: string; tone: keyof Colors | null }> = {
  todo: { label: "Chưa làm", tone: null },
  blocked: { label: "Bị chặn", tone: "statusDanger" },
  verify: { label: "Chưa kiểm chứng", tone: "statusWarning" },
  propose: { label: "Agent đề xuất", tone: "accent" },
  ask: { label: "Chờ bạn chốt", tone: "statusWarning" },
};

function KindTag({ theme, kind }: { theme: Theme; kind: ItemKind }) {
  const look = kindLook[kind];
  const color = look.tone ? theme.colors[look.tone] : theme.colors.foreground;
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: 6,
        borderRadius: 999,
        backgroundColor:
          tint(look.tone ? color : theme.colors.foregroundMuted, 0.18) ??
          theme.colors.surface2,
      }}
    >
      <Text style={{ fontSize: 11, lineHeight: 18, fontWeight: "700", color }}>
        {look.label}
      </Text>
    </View>
  );
}

function clock(at: string) {
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? ""
    : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function title(row: Row) {
  return (
    row.agent.title ||
    row.agent.cwd.split("/").filter(Boolean).at(-1) ||
    row.agent.provider
  );
}

function relativeTime(at: string) {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "";
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "vừa xong";
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} giờ`;
  return `${Math.round(hours / 24)} ngày`;
}

function blockedReason(row: Row) {
  if (row.error || !row.data) return "Không đọc được phiên nên chưa thể gửi.";
  if (row.signal.native) return "Trả lời bằng điều khiển của Paseo.";
  if (row.agent.status === "closed") return "Phiên đã đóng, không nhận tin mới.";
  if (row.signal.state === "running")
    return "Phiên đang chạy. Chờ lượt hiện tại xong để gửi.";
  return "Trạng thái phiên chưa cho phép gửi.";
}

export function Radar({ theme, navigation }: PluginWorkspacePanelProps) {
  const toast = useToast();
  function openAgent(ref: AgentRef) {
    if (!navigation) {
      toast.error("Paseo không hỗ trợ mở phiên từ panel này.");
      return;
    }
    navigation.openAgent({ agentId: ref.id, serverId: ref.hostId });
  }

  const paseo = usePaseo();
  const refs = useAgents({ where: (agent) => !isBotSession(agent) });
  const hosts = useHosts();
  const settings = useSettings(preferences);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [contextOpen, setContextOpen] = useState<string | null>(null);
  const [focusedInput, setFocusedInput] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sending, setSending] = useState(false);
  // Open items picked for the draft of each session, and which item details are shown.
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [itemOpen, setItemOpen] = useState<Record<string, boolean>>({});
  const [closedOpen, setClosedOpen] = useState<Record<string, boolean>>({});
  const [loopsFolded, setLoopsFolded] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const [inputHeight, setInputHeight] = useState<Record<string, number>>({});
  const sendingRef = useRef(false);
  const publish = useCallback((key: string, session: Session | null) => {
    setSessions((previous) => {
      if (session) return { ...previous, [key]: session };
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);

  const c = theme.colors;
  const meta = { color: c.foregroundMuted, fontSize: 12, lineHeight: 16 };
  const body = { color: c.foreground, fontSize: 13, lineHeight: 19 };
  const stored = settings.status === "ready" ? settings.values : null;
  const allRows: Row[] = refs
    .flatMap((ref) => {
      const session = sessions[ref.key];
      if (!session) return [];
      const signal = describe(session.agent, session.data);
      const loops = readStore(session.agent.metadata);
      return [
        {
          ...session,
          signal,
          loops,
          open: openItems(loops),
          // Items the agent recorded replace the prose "not verified" guess.
          warning: !!signal.warning && !(signal.warningInferred && openItems(loops).length),
          changed:
            !!stored && !!session.data && changedSince(ref.key, signal, stored.seen),
        },
      ];
    })
    .sort((a, b) => compareSignals(a.signal, b.signal));

  const projectOptions = groupByProject(allRows).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  const projectMissing =
    projectKey !== null &&
    allRows.length === refs.length &&
    !projectOptions.some((group) => group.key === projectKey);
  useEffect(() => {
    if (projectMissing) setProjectKey(null);
  }, [projectMissing]);
  const rows =
    projectKey === null
      ? allRows
      : allRows.filter((row) => row.projectKey === projectKey);
  const changes = rows
    .filter((row) => row.changed)
    .sort((a, b) => Date.parse(b.signal.at) - Date.parse(a.signal.at));
  const eligible = rows.filter((row) => !row.error && !row.loading);
  const bestSignal = recommend(eligible.map((row) => row.signal));
  const best = eligible.find((row) => row.signal === bestSignal);
  // Sessions that need the user sit on top; every session also stays in its project group.
  const attention = [
    ...(best ? [best] : []),
    ...rows.filter(
      (row) =>
        row !== best && (needsInput(row.signal.state) || row.warning),
    ),
  ];
  const inboxCount = rows.filter((row) => needsInput(row.signal.state)).length;
  const runningCount = rows.filter((row) => row.signal.state === "running").length;
  const loopCount = rows.reduce((total, row) => total + row.open.length, 0);
  const latest = (row: Row) => Date.parse(row.signal.at) || 0;
  const projects = groupByProject(
    [...rows].sort((a, b) => latest(b) - latest(a)),
  ).sort(
    (a, b) =>
      Number(b.rows.some((row) => attention.includes(row))) -
        Number(a.rows.some((row) => attention.includes(row))) ||
      latest(b.rows[0]) - latest(a.rows[0]),
  );
  const duplicateLabels = new Set(
    projects
      .map((group) => group.label)
      .filter((label, index, all) => all.indexOf(label) !== index),
  );
  const loading =
    allRows.length < refs.length || allRows.some((row) => row.loading);
  const filtering = projectKey !== null;

  async function markRowSeen(row: Row) {
    if (!row.changed || !row.data) return;
    if (settings.status !== "ready" || settings.saving) return;
    await settings.save(
      {
        ...settings.values,
        seen: pruneRecords(
          {
            ...settings.values.seen,
            [row.agent.ref.key]: {
              version: row.signal.checkpointVersion,
              state: row.signal.state,
              status: row.agent.status,
              at: row.data.details.at ?? row.signal.at,
            },
          },
          200,
          (value) => value.at || "",
        ),
      },
      settings.revision,
    );
  }

  // A session can show both on top and in its project, so selection names the place.
  function toggle(row: Row, place: string, focus = false) {
    if (sendingRef.current) return;
    const key = row.agent.ref.key;
    const id = place + "|" + key;
    if (selected === id && !focus) {
      setSelected(null);
      return;
    }
    setSelected(id);
    setFocusKey(focus ? key : null);
    void markRowSeen(row);
  }

  function setDraftText(row: Row, text: string) {
    const key = row.agent.ref.key;
    setDrafts((previous) => {
      const existing = previous[key];
      if (existing) return { ...previous, [key]: { ...existing, text } };
      if (!row.data) return previous;
      return {
        ...previous,
        [key]: { key, version: row.data.details.version, text },
      };
    });
  }

  function dropDraft(key: string) {
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
    setPicked((previous) => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  // Re-reads the agent's metadata before writing, so an item the agent just
  // recorded is not dropped by the user's change.
  async function updateLoops(
    row: Row,
    change: (store: OpenItemsStore | null, now: string) => OpenItemsStore | null,
  ) {
    const key = row.agent.ref.key;
    setWriting(key);
    try {
      const handle = paseo.agents.ref(row.agent.ref);
      await handle.refresh().catch(() => null);
      const latest = readStore(handle.current()?.metadata ?? row.agent.metadata);
      const next = change(latest, new Date().toISOString());
      if (next) await handle.setMetadata({ [OPEN_ITEMS_KEY]: toJson(next) } as never);
      return true;
    } catch (e) {
      toast.error(
        e instanceof Error ? `Không lưu được việc treo: ${e.message}` : "Không lưu được việc treo.",
      );
      return false;
    } finally {
      setWriting((current) => (current === key ? null : current));
    }
  }

  // Picking an item adds one line to the draft; unpicking removes that line and keeps the user's edits.
  function pick(row: Row, items: OpenItem[], place: string) {
    const key = row.agent.ref.key;
    const already = new Set(picked[key] ?? []);
    const fresh = items.filter((item) => !already.has(item.id));
    if (!fresh.length || !row.signal.canSend) return;
    const current = drafts[key]?.text ?? "";
    const text = [current.trim() ? current.replace(/\s+$/, "") : GIVE_HEAD, ...fresh.map(giveLine)].join(
      "\n",
    );
    setDraftText(row, text);
    setPicked((previous) => ({
      ...previous,
      [key]: [...(previous[key] ?? []), ...fresh.map((item) => item.id)],
    }));
    setSelected(place + "|" + key);
    setFocusKey(key);
    void markRowSeen(row);
  }

  function unpick(row: Row, item: OpenItem) {
    const key = row.agent.ref.key;
    const rest = (picked[key] ?? []).filter((id) => id !== item.id);
    setPicked((previous) => ({ ...previous, [key]: rest }));
    const lines = (drafts[key]?.text ?? "").split("\n").filter((line) => line !== giveLine(item));
    const text = lines.join("\n");
    setDraftText(row, !rest.length && text.trim() === GIVE_HEAD ? "" : text);
  }

  function closeItem(row: Row, item: OpenItem) {
    if (picked[row.agent.ref.key]?.includes(item.id)) unpick(row, item);
    void updateLoops(row, (store, now) => (store ? closeByUser(store, [item.id], now) : null));
  }

  async function scan(row: Row) {
    if (!row.data || !row.signal.canSend || sendingRef.current) return;
    const ok = await updateLoops(row, (store, now) => requestScan(store, now));
    if (!ok) return;
    try {
      await sendReply(
        paseo.agents.ref(row.agent.ref),
        row.data.details.version,
        scanPrompt(row.loops),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không gửi được yêu cầu rà.");
      void updateLoops(row, (store, now) => (store ? cancelScan(store, now) : null));
    }
  }

  // waiting: the agent has the request; failed: its turn ended without calling the tool.
  function scanState(row: Row) {
    const store = row.loops;
    if (!scanPending(store)) return null;
    const requested = Date.parse(store!.scanRequestedAt!);
    const activity = Date.parse(row.agent.lastActivityAt ?? "");
    const working =
      row.signal.state === "running" ||
      row.agent.status === "initializing" ||
      !!row.data?.busy;
    return !working && activity > requested + 2000 ? "failed" : "waiting";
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
      },
      settings.revision,
    );
  }

  // The session is re-read right before sending; a changed session rejects the send.
  async function send(row: Row, draft: Draft) {
    if (
      draft.key !== row.agent.ref.key ||
      !row.signal.canSend ||
      draft.version !== row.data?.details.version ||
      !draft.text.trim() ||
      sendingRef.current
    )
      return;
    sendingRef.current = true;
    setSending(true);
    try {
      await sendReply(paseo.agents.ref(row.agent.ref), draft.version, draft.text);
      const given = picked[row.agent.ref.key] ?? [];
      dropDraft(row.agent.ref.key);
      if (given.length)
        void updateLoops(row, (store, now) => (store ? markGiven(store, given, now) : null));
      toast.show(`Đã gửi đến ${title(row)}.`, { variant: "success" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gửi thất bại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  function problemOf(row: Row) {
    const { signal } = row;
    const quota =
      /you(?:’|'|\s)ve hit your usage limit/i.test(signal.summary) ||
      /(?:hết hạn mức|đã chạm hạn mức|vượt quá hạn mức)/i.test(signal.summary);
    const retry =
      signal.summary.match(/(?:try again|resets?)\s+(?:at\s+)?([^.!\n]+)/i)?.[1] ??
      signal.summary.match(/thử lại(?:\s+(?:lúc|vào lúc))?\s+([^.!\n]+)/i)?.[1];
    if (quota) return `Hết hạn mức${retry ? ` · Thử lại lúc ${retry}` : ""}`;
    if (needsInput(signal.state)) return signal.summary;
    if (row.warning) return signal.warning;
    return signal.summary;
  }

  // The one look that says what kind of decision this session needs.
  function kindOf(row: Row): Look {
    const { signal, agent } = row;
    const sure = (
      level: Level,
      label: string,
      heading: string,
      icon: string,
      tone: keyof Colors,
      motion: Motion,
    ): Look => ({ level, label, heading, icon, tone, motion, prominent: true, guess: false });
    const quiet = (label: string, heading: string, icon: string, guess = false): Look => ({
      label,
      heading,
      icon,
      tone: "foregroundMuted",
      motion: null,
      level: null,
      prominent: false,
      guess,
    });
    if (signal.state === "permission")
      return sure("urgent", "Chờ bạn cấp quyền", "Agent xin quyền", "ShieldAlert", "statusWarning", "pulse");
    if (signal.state === "question" && signal.native)
      return sure("urgent", "Đang hỏi bạn", "Agent hỏi", "MessageCircleQuestion", "statusWarning", "pulse");
    if (agent.status === "error")
      return sure("urgent", "Lỗi", "Lỗi", "CircleX", "statusDanger", "pulse");
    if (signal.state === "blocked")
      return sure("urgent", "Bị chặn", "Trở ngại", "OctagonAlert", "statusDanger", "pulse");
    if (agent.status === "initializing")
      return sure("active", "Đang khởi tạo", "Đang làm", "LoaderCircle", "statusSuccess", "spin");
    if (signal.state === "running")
      return sure("active", "Đang chạy", "Đang làm", "LoaderCircle", "statusSuccess", "spin");
    if (signal.state === "question")
      return quiet("Có thể đang hỏi bạn", "Agent có thể đang hỏi", "MessageCircleQuestion", true);
    if (row.warning && !signal.warningInferred)
      return sure("review", "Cần kiểm tra", "Cần kiểm tra", "SearchCheck", "statusWarning", null);
    if (row.warning)
      return quiet("Có thể chưa kiểm thử", "Có thể chưa kiểm thử", "SearchCheck", true);
    if (signal.finished)
      return sure("review", "Xong · chờ bạn xem", "Kết quả", "CircleCheck", "statusSuccess", null);
    if (signal.state === "done")
      return quiet("Có thể đã xong", "Kết quả", "CircleCheck", true);
    if (agent.status === "closed")
      return quiet("Đã đóng", "Phản hồi cuối", "CircleSlash");
    return quiet("Đang nghỉ", "Phản hồi gần nhất", "CircleDot");
  }

  const line = tint(c.foreground, 0.16) ?? c.border;
  const inputLine = tint(c.foreground, 0.3) ?? c.border;

  function openSession(row: Row) {
    void markRowSeen(row);
    openAgent(row.agent.ref);
  }

  function composer(row: Row) {
    const key = row.agent.ref.key;
    const draft = drafts[key];
    if (!row.signal.canSend && !draft) return null;
    const versionChanged =
      !!draft && !!row.data && row.data.details.version !== draft.version;
    const stale = !!draft && (!row.signal.canSend || versionChanged);
    const text = draft?.text ?? "";
    const focused = focusedInput === key;
    const submit = () => {
      if (draft && !stale) void send(row, draft);
    };
    return (
      <View style={{ gap: 6 }}>
        <TextInput
          multiline
          autoFocus={focusKey === key}
          value={text}
          editable={!sending}
          accessibilityLabel={`Tin nhắn gửi đến ${title(row)}`}
          onFocus={() => setFocusedInput(key)}
          onBlur={() => setFocusedInput((current) => (current === key ? null : current))}
          onChangeText={(value) => setDraftText(row, value)}
          onContentSizeChange={(event) => {
            const height = Math.ceil(event.nativeEvent.contentSize.height);
            setInputHeight((previous) =>
              previous[key] === height ? previous : { ...previous, [key]: height },
            );
          }}
          onKeyPress={(event) => {
            const native = event.nativeEvent as {
              key: string;
              ctrlKey?: boolean;
              metaKey?: boolean;
            };
            if (native.key === "Enter" && (native.ctrlKey || native.metaKey)) {
              (event as { preventDefault?: () => void }).preventDefault?.();
              submit();
            }
          }}
          placeholder="Nhắn cho agent… (Ctrl+Enter để gửi)"
          placeholderTextColor={c.foregroundMuted}
          style={{
            ...body,
            fontSize: 14,
            lineHeight: 20,
            minHeight: 56,
            maxHeight: 220,
            height: Math.min(220, Math.max(56, (inputHeight[key] ?? 0) + 2)),
            padding: 10,
            borderWidth: 1,
            borderColor: focused ? c.accent : inputLine,
            borderRadius: 8,
            backgroundColor: c.surface2,
            textAlignVertical: "top",
          }}
        />
        {stale && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Text style={{ ...meta, color: c.statusWarning, flexShrink: 1 }}>
              {row.signal.canSend
                ? "Phiên vừa có hoạt động mới. Xem lại nội dung ở trên trước khi gửi."
                : blockedReason(row)}
            </Text>
            {row.signal.canSend && versionChanged && (
              <Button
                theme={theme}
                variant="ghost"
                onPress={() =>
                  setDrafts((previous) => ({
                    ...previous,
                    [key]: { ...draft!, version: row.data!.details.version },
                  }))
                }
              >
                Đã xem, giữ nháp
              </Button>
            )}
          </View>
        )}
      </View>
    );
  }

  // The two session actions: chat quickly here (secondary) or open the chat in Paseo (primary).
  function actions(row: Row, place: string, withSend: boolean) {
    const key = row.agent.ref.key;
    const draft = drafts[key];
    const canChat = row.signal.canSend && !row.signal.native;
    const stale =
      !!draft &&
      (!row.signal.canSend || row.data?.details.version !== draft.version);
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {!!navigation && (
          <Button
            theme={theme}
            variant="primary"
            icon="ExternalLink"
            label={`Mở phiên ${title(row)}`}
            onPress={() => openSession(row)}
          >
            Mở phiên
          </Button>
        )}
        <View style={{ flex: 1 }} />
        {withSend && !!draft && (
          <Button theme={theme} variant="ghost" disabled={sending} onPress={() => dropDraft(key)}>
            Xóa nháp
          </Button>
        )}
        {withSend && (canChat || !!draft) && (
          <Button
            theme={theme}
            variant="primary"
            label={`Gửi đến ${title(row)} (Ctrl+Enter)`}
            disabled={sending || stale || !draft?.text.trim()}
            onPress={() => draft && void send(row, draft)}
          >
            {sending
              ? "Đang gửi…"
              : picked[key]?.length
                ? `Gửi ${picked[key].length} việc`
                : "Gửi"}
          </Button>
        )}
        {!withSend && canChat && (
          <Button
            theme={theme}
            variant="secondary"
            icon="MessageSquare"
            disabled={sending}
            onPress={() => toggle(row, place, true)}
          >
            Nhắn
          </Button>
        )}
      </View>
    );
  }

  function details(row: Row, place: string) {
    const key = row.agent.ref.key;
    const showContext = contextOpen === key;
    const kind = kindOf(row);
    return (
      <View style={{ gap: 12, paddingTop: 4 }}>
        <ReadingSection theme={theme} label={kind.heading} text={problemOf(row)} />
        {row.signal.native && (
          <Text style={meta}>
            Câu hỏi hoặc yêu cầu quyền này được xử lý trong phiên Paseo.
          </Text>
        )}
        {loopsPanel(row, place)}
        {composer(row)}
        {!row.signal.canSend &&
          !drafts[key] &&
          !row.signal.native &&
          (row.signal.state === "running" ||
            row.agent.status === "closed" ||
            !!row.error) && <Text style={meta}>{blockedReason(row)}</Text>}
        {!!row.error && (
          <Text selectable style={{ ...meta, color: c.statusWarning }}>
            {row.error}
          </Text>
        )}
        {actions(row, place, true)}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showContext }}
          onPress={() => setContextOpen(showContext ? null : key)}
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            minHeight: 32,
            paddingHorizontal: 4,
            borderRadius: 6,
            backgroundColor: hoverOf(state) ? c.surface2 : "transparent",
          })}
        >
          <Icon
            name={showContext ? "ChevronDown" : "ChevronRight"}
            size={14}
            color={c.foregroundMuted}
          />
          <Text style={{ fontSize: 13, fontWeight: "600", color: c.foregroundMuted }}>
            Ngữ cảnh
          </Text>
          <Text style={meta}>· tiến độ, yêu cầu</Text>
        </Pressable>
        {showContext && (
          <View style={{ gap: 14, paddingLeft: 4 }}>
            <ReadingSection
              theme={theme}
              label="Tiến độ"
              text={
                row.data?.details.answer ||
                row.data?.details.progress ||
                row.signal.summary
              }
            />
            <ReadingSection
              theme={theme}
              label="Yêu cầu"
              text={row.data?.details.goal || "Chưa thấy yêu cầu trong lịch sử gần đây."}
            />
          </View>
        )}
      </View>
    );
  }

  function itemRow(row: Row, item: OpenItem, place: string) {
    const key = row.agent.ref.key;
    const id = key + "|" + item.id;
    const isPicked = !!picked[key]?.includes(item.id);
    const shown = !!itemOpen[id];
    return (
      <View
        key={item.id}
        style={{
          gap: 4,
          padding: 8,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: isPicked ? c.accent : "transparent",
          backgroundColor: c.surface1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <KindTag theme={theme} kind={item.kind} />
          {!!item.givenAt && (
            <Text style={{ ...meta, fontSize: 11, fontStyle: "italic" }}>
              Đã giao lúc {clock(item.givenAt)} · chờ agent làm
            </Text>
          )}
        </View>
        <Text selectable numberOfLines={shown ? undefined : 2} style={body}>
          {item.title}
        </Text>
        {shown && !!item.detail && (
          <View
            style={{ borderLeftWidth: 2, borderColor: line, paddingLeft: 8, minWidth: 0 }}
          >
            <Markdown>{stripRemoteImages(item.detail)}</Markdown>
          </View>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {!!item.detail && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: shown }}
              onPress={() => setItemOpen((previous) => ({ ...previous, [id]: !shown }))}
              style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 }}
            >
              <Icon
                name={shown ? "ChevronUp" : "ChevronDown"}
                size={12}
                color={c.foregroundMuted}
              />
              <Text style={meta}>{shown ? "Thu gọn" : "Chi tiết"}</Text>
            </Pressable>
          )}
          <View style={{ flex: 1 }} />
          <Button
            theme={theme}
            variant="secondary"
            icon={isPicked ? "CircleCheck" : "MessageSquare"}
            label={`${isPicked ? "Bỏ chọn" : "Giao cho agent"}: ${item.title}`}
            disabled={sending || (!isPicked && !row.signal.canSend)}
            onPress={() => (isPicked ? unpick(row, item) : pick(row, [item], place))}
          >
            {isPicked ? "Đã chọn" : "Giao"}
          </Button>
          <Button
            theme={theme}
            variant="ghost"
            label={`Đóng việc: ${item.title}`}
            disabled={sending || writing === key}
            onPress={() => closeItem(row, item)}
          >
            Đóng
          </Button>
        </View>
      </View>
    );
  }

  // Collapsed cards show at most two items; the rest open with the card.
  function loopsPreview(row: Row) {
    if (!row.open.length) return null;
    const more = row.open.length - 2;
    return (
      <View style={{ gap: 4, padding: 8, borderRadius: 6, backgroundColor: c.surface2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="ListTodo" size={13} color={c.foreground} />
          <Text style={{ fontSize: 12, fontWeight: "700", color: c.foreground }}>
            Việc còn treo · {row.open.length}
          </Text>
        </View>
        {row.open.slice(0, 2).map((item) => (
          <View key={item.id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <KindTag theme={theme} kind={item.kind} />
            <Text numberOfLines={1} style={{ ...body, flex: 1 }}>
              {item.title}
            </Text>
          </View>
        ))}
        {more > 0 && <Text style={meta}>+ {more} việc khác · bấm thẻ để xem</Text>}
      </View>
    );
  }

  function scanLine(row: Row) {
    const state = scanState(row);
    const store = row.loops;
    if (state === "waiting")
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ActivityIndicator size="small" color={c.accent} />
          <Text style={{ ...meta, flex: 1 }}>Đang nhờ agent rà toàn phiên…</Text>
          <Button
            theme={theme}
            variant="ghost"
            onPress={() =>
              void updateLoops(row, (current, now) => (current ? cancelScan(current, now) : null))
            }
          >
            Hủy
          </Button>
        </View>
      );
    const note =
      state === "failed"
        ? "Agent chưa ghi việc treo qua tool. Host này có thể chưa chạy Radar, hoặc provider không hỗ trợ tool của plugin."
        : !store
          ? "Phiên này chưa có danh sách việc treo."
          : store.scanFinishedAt && store.scanFinishedAt === store.updatedAt
            ? `Rà lúc ${clock(store.scanFinishedAt)} · thêm ${store.scanAdded ?? 0} việc, đóng ${store.scanClosed ?? 0} việc`
            : relativeTime(store.updatedAt) === "vừa xong" || !relativeTime(store.updatedAt)
              ? "Danh sách vừa cập nhật"
              : `Cập nhật ${relativeTime(store.updatedAt)} trước`;
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon
          name={state === "failed" ? "CircleAlert" : "Bot"}
          size={13}
          color={state === "failed" ? c.statusWarning : c.foregroundMuted}
        />
        <Text
          style={{ ...meta, flex: 1, color: state === "failed" ? c.statusWarning : c.foregroundMuted }}
        >
          {note}
          {!row.signal.canSend && !row.signal.native && row.signal.state === "running"
            ? " Agent đang chạy, rà khi agent rảnh."
            : ""}
        </Text>
        <Button
          theme={theme}
          icon="ScanLine"
          label={`Rà việc treo của ${title(row)}`}
          disabled={sending || writing === row.agent.ref.key || !row.signal.canSend}
          onPress={() => void scan(row)}
        >
          {state === "failed" ? "Thử lại" : "Rà việc treo"}
        </Button>
      </View>
    );
  }

  function loopsPanel(row: Row, place: string) {
    const key = row.agent.ref.key;
    const closed = closedItems(row.loops);
    const showClosed = !!closedOpen[key];
    const free = row.open.filter(
      (item) => !item.givenAt && !picked[key]?.includes(item.id),
    );
    return (
      <View style={{ gap: 8 }}>
        {(row.open.length > 0 || closed.length > 0) && (
          <View style={{ gap: 4, padding: 8, borderRadius: 6, backgroundColor: c.surface2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="ListTodo" size={13} color={c.foreground} />
              <Text style={{ fontSize: 12, fontWeight: "700", color: c.foreground, flex: 1 }}>
                Việc còn treo · {row.open.length}
              </Text>
              {free.length > 1 && row.signal.canSend && (
                <Button theme={theme} variant="ghost" onPress={() => pick(row, free, place)}>
                  Giao tất cả
                </Button>
              )}
            </View>
            {row.open.length ? (
              row.open.map((item) => itemRow(row, item, place))
            ) : (
              <Text style={meta}>Không còn việc treo.</Text>
            )}
            {closed.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showClosed }}
                onPress={() => setClosedOpen((previous) => ({ ...previous, [key]: !showClosed }))}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 }}
              >
                <Icon
                  name={showClosed ? "ChevronDown" : "ChevronRight"}
                  size={12}
                  color={c.foregroundMuted}
                />
                <Text style={meta}>{closed.length} việc đã đóng</Text>
              </Pressable>
            )}
            {showClosed &&
              closed.map((item) => (
                <View
                  key={item.id}
                  style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, paddingLeft: 14 }}
                >
                  <KindTag theme={theme} kind={item.kind} />
                  <Text
                    style={{
                      ...body,
                      flex: 1,
                      color: c.foregroundMuted,
                      textDecorationLine: "line-through",
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text style={{ ...meta, fontSize: 11 }}>
                    {item.closedBy === "user" ? "bạn đóng" : "agent làm xong"}
                  </Text>
                </View>
              ))}
          </View>
        )}
        {scanLine(row)}
      </View>
    );
  }

  // "top" cards say what happened and offer the two actions; "list" rows stay one line until opened.
  function card(row: Row, place: "top" | "list", pinned = false) {
    const { agent, signal } = row;
    const key = agent.ref.key;
    const open = selected === place + "|" + key;
    const compact = place === "list" && !open;
    const kind = kindOf(row);
    const tone = c[kind.tone];
    const draft = drafts[key];
    const time = relativeTime(signal.at);
    const previous = stored?.seen[key];
    const level = kind.level ? levelStyle[kind.level] : null;
    const border = level ? (tint(tone, level.border) ?? tone) : pinned ? c.accent : line;
    const fill = level && level.fill ? tint(tone, level.fill) : null;
    return (
      <View
        key={key}
        style={{
          marginHorizontal: 8,
          marginBottom: compact ? 4 : 8,
          paddingHorizontal: 10,
          paddingVertical: compact ? 7 : 10,
          gap: compact ? 0 : 8,
          borderRadius: 8,
          borderWidth: pinned ? 2 : (level?.borderWidth ?? 1),
          borderColor: border,
          backgroundColor: fill ?? (pinned || open ? c.surface1 : c.surface0),
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title(row)}, ${kind.label}, ${open ? "thu gọn" : "xem chi tiết"}`}
          accessibilityState={{ expanded: open }}
          disabled={sending}
          onPress={() => toggle(row, place)}
          style={{ gap: 3 }}
        >
          {pinned && (
            <Text style={{ fontSize: 11, fontWeight: "700", color: c.accent }}>
              NÊN LÀM TIẾP
            </Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {row.changed && (
              <View
                accessibilityLabel="Có cập nhật mới"
                style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }}
              />
            )}
            {!kind.prominent && (
              <Icon name={kind.icon} size={13} color={c.foregroundMuted} />
            )}
            <Text
              numberOfLines={1}
              style={{ flex: 1, color: c.foreground, fontSize: 14, fontWeight: "600" }}
            >
              {title(row)}
            </Text>
            {compact && row.open.length > 0 && (
              <View
                accessibilityLabel={`${row.open.length} việc còn treo`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 3,
                  paddingHorizontal: 7,
                  borderRadius: 999,
                  backgroundColor: c.surface2,
                }}
              >
                <Icon name="ListTodo" size={11} color={c.foreground} />
                <Text style={{ fontSize: 12, lineHeight: 18, fontWeight: "600", color: c.foreground }}>
                  {row.open.length}
                </Text>
              </View>
            )}
            {row.loading ? (
              <ActivityIndicator size="small" color={c.foregroundMuted} />
            ) : (
              !!time && <Text style={meta}>{time}</Text>
            )}
            <Icon
              name={open ? "ChevronUp" : "ChevronDown"}
              size={14}
              color={c.foregroundMuted}
            />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {kind.prominent && <StatusPill theme={theme} look={kind} />}
            <Text numberOfLines={1} style={{ ...meta, flex: 1 }}>
              {kind.prominent ? "" : `${statusLabels[agent.status]} · `}
              {place === "list" ? row.workspace : `${row.project} › ${row.workspace}`}
              {draft?.text.trim() && !open ? " · Nháp chưa gửi" : ""}
            </Text>
          </View>
          {row.changed && previous && previous.status && previous.status !== agent.status && (
            <Text numberOfLines={1} style={{ ...meta, color: c.accent }}>
              {statusChange(previous.status, agent.status)}
            </Text>
          )}
          {!open && (
            <Text
              numberOfLines={compact ? 1 : 2}
              style={{
                ...body,
                marginTop: 2,
                color: kind.prominent ? c.foreground : c.foregroundMuted,
              }}
            >
              {kind.guess && (
                <Text style={{ fontStyle: "italic", fontWeight: "600" }}>
                  {kind.label}:{" "}
                </Text>
              )}
              {previewText(problemOf(row))}
            </Text>
          )}
          {!!row.error && !open && !compact && (
            <Text numberOfLines={2} style={{ ...meta, color: c.statusWarning }}>
              {row.error}
            </Text>
          )}
          {!open && !compact && loopsPreview(row)}
        </Pressable>
        {!compact && !open && actions(row, place, false)}
        {open && details(row, place)}
      </View>
    );
  }

  // Every session's open items in one place, newest first, for a final review pass.
  function loopsSection() {
    const owners = rows
      .filter((row) => row.open.length)
      .sort(
        (a, b) =>
          Math.max(...b.open.map((item) => Date.parse(item.createdAt) || 0)) -
          Math.max(...a.open.map((item) => Date.parse(item.createdAt) || 0)),
      );
    if (!owners.length) return null;
    return (
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !loopsFolded }}
          onPress={() => setLoopsFolded(!loopsFolded)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 12,
            paddingTop: 14,
            paddingBottom: 6,
          }}
        >
          <Icon name="ListTodo" size={14} color={c.foreground} />
          <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: "600", color: c.foreground }}>
            Việc còn treo
          </Text>
          <Text style={{ ...meta, flex: 1 }}>
            {loopCount} việc · {owners.length} phiên
          </Text>
          <Icon
            name={loopsFolded ? "ChevronRight" : "ChevronDown"}
            size={14}
            color={c.foregroundMuted}
          />
        </Pressable>
        {!loopsFolded &&
          owners.map((row) => {
            const key = row.agent.ref.key;
            const open = selected === "loops|" + key;
            return (
              <View
                key={key}
                style={{
                  marginHorizontal: 8,
                  marginBottom: 8,
                  padding: 8,
                  gap: 6,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: open ? c.accent : line,
                  backgroundColor: c.surface2,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  accessibilityLabel={`${title(row)}, ${row.open.length} việc còn treo`}
                  onPress={() => toggle(row, "loops")}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ flexShrink: 1, fontSize: 13, fontWeight: "600", color: c.foreground }}
                  >
                    {title(row)}
                  </Text>
                  <Text numberOfLines={1} style={{ ...meta, flex: 1 }}>
                    · {row.project} · {relativeTime(row.signal.at)}
                  </Text>
                  <Icon
                    name={open ? "ChevronUp" : "ChevronDown"}
                    size={14}
                    color={c.foregroundMuted}
                  />
                </Pressable>
                {row.open.map((item) => itemRow(row, item, "loops"))}
                {open && (
                  <View style={{ gap: 8 }}>
                    {composer(row)}
                    {actions(row, "loops", true)}
                  </View>
                )}
              </View>
            );
          })}
      </View>
    );
  }

  function sectionHeading(label: string, count: number) {
    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 12,
          paddingTop: 14,
          paddingBottom: 6,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ fontSize: 13, fontWeight: "600", color: c.foregroundMuted }}
        >
          {label}
        </Text>
        <Text style={{ ...meta, fontVariant: ["tabular-nums"] }}>{count}</Text>
      </View>
    );
  }

  function projectGroup(group: (typeof projects)[number]) {
    // A filtered project always stays open; otherwise the user can fold it.
    const open = filtering || !collapsed[group.key];
    const urgent = group.rows.some((row) => attention.includes(row));
    const fresh = group.rows.some((row) => row.changed);
    const host =
      duplicateLabels.has(group.label) &&
      (hosts.find((item) => item.serverId === group.hostId)?.label ||
        group.hostId);
    return (
      <View key={group.key}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`Dự án ${group.label}, ${group.rows.length} phiên`}
          disabled={filtering}
          onPress={() =>
            setCollapsed((previous) => ({
              ...previous,
              [group.key]: !previous[group.key],
            }))
          }
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            marginHorizontal: 8,
            marginTop: 6,
            paddingHorizontal: 6,
            minHeight: 32,
            borderRadius: 6,
            backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
          })}
        >
          <Icon
            name={open ? "ChevronDown" : "ChevronRight"}
            size={14}
            color={c.foregroundMuted}
          />
          <Icon name="FolderGit2" size={14} color={c.foregroundMuted} />
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontSize: 13,
              fontWeight: "600",
              color: c.foreground,
            }}
          >
            {group.label}
            {host ? ` · ${host}` : ""}
          </Text>
          <Text style={{ ...meta, fontVariant: ["tabular-nums"] }}>
            {group.rows.length}
          </Text>
          <View style={{ flex: 1 }} />
          {urgent && (
            <Icon name="CircleAlert" size={13} color={c.statusWarning} />
          )}
          {fresh && (
            <View
              accessibilityLabel="Có cập nhật mới"
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: c.accent,
              }}
            />
          )}
        </Pressable>
        {open && group.rows.map((row) => card(row, "list"))}
      </View>
    );
  }

  const hostName = (hostId: string) =>
    hosts.find((item) => item.serverId === hostId)?.label || hostId;
  const optionLabel = (group: (typeof projectOptions)[number]) =>
    projectOptions.filter((item) => item.label === group.label).length > 1
      ? `${group.label} · ${hostName(group.hostId)}`
      : group.label;
  const selectedProject = projectOptions.find(
    (group) => group.key === projectKey,
  );
  const projectName = selectedProject
    ? optionLabel(selectedProject)
    : "Tất cả dự án";

  const summary = [
    inboxCount ? `${inboxCount} cần bạn` : "",
    runningCount ? `${runningCount} đang chạy` : "",
    loopCount ? `${loopCount} việc treo` : "",
    `${allRows.length} phiên`,
  ]
    .filter(Boolean)
    .join(" · ");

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
      <View
        style={{
          paddingHorizontal: 12,
          paddingTop: 12,
          paddingBottom: 8,
          gap: 8,
          borderBottomWidth: 1,
          borderColor: c.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: c.foreground, fontSize: 16, fontWeight: "700" }}>
              Radar
            </Text>
            <Text numberOfLines={1} style={meta}>
              {loading && !rows.length
                ? "Đang tải phiên…"
                : summary || "Không có phiên nào cần bạn"}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Lọc theo dự án: ${projectName}`}
            accessibilityState={{ expanded: menu }}
            onPress={() => setMenu(!menu)}
            style={(state) => ({
              maxWidth: 180,
              minHeight: 32,
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: filtering ? c.accent : c.border,
              backgroundColor: hoverOf(state) || menu ? c.surface2 : "transparent",
            })}
          >
            <Icon
              name="FolderGit2"
              size={14}
              color={filtering ? c.accent : c.foregroundMuted}
            />
            <Text
              numberOfLines={1}
              style={{ fontSize: 13, color: c.foreground, flexShrink: 1 }}
            >
              {projectName}
            </Text>
            <Icon
              name={menu ? "ChevronUp" : "ChevronDown"}
              size={14}
              color={c.foregroundMuted}
            />
          </Pressable>
        </View>
        {menu && (
          <ScrollView
            nestedScrollEnabled
            style={{
              maxHeight: 260,
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 8,
              backgroundColor: c.surface1,
            }}
            contentContainerStyle={{ padding: 4 }}
          >
            {[
              { key: null, label: "Tất cả dự án", count: allRows.length },
              ...projectOptions.map((group) => ({
                key: group.key as string | null,
                label: optionLabel(group),
                count: group.rows.length,
              })),
            ].map((option) => {
              const active = option.key === projectKey;
              return (
                <Pressable
                  key={option.key ?? "all"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setProjectKey(option.key);
                    setMenu(false);
                    setSelected(null);
                  }}
                  style={(state) => ({
                    minHeight: 34,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: 8,
                    borderRadius: 6,
                    backgroundColor:
                      active || hoverOf(state) ? c.surface2 : "transparent",
                  })}
                >
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, fontSize: 13, color: c.foreground }}
                  >
                    {option.label}
                  </Text>
                  <Text style={{ ...meta, fontVariant: ["tabular-nums"] }}>
                    {option.count}
                  </Text>
                  <View style={{ width: 14 }}>
                    {active && <Icon name="Check" size={14} color={c.accent} />}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {changes.length > 0 && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View
              style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }}
            />
            <Text style={{ ...meta, flex: 1 }}>
              {changes.length} phiên có cập nhật mới
            </Text>
            <Button
              theme={theme}
              variant="ghost"
              disabled={settings.saving}
              onPress={() => void markSeen()}
            >
              Đánh dấu đã xem
            </Button>
          </View>
        )}
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        {(settings.status === "error" || settings.status === "invalid") && (
          <View style={{ margin: 12, gap: 6 }}>
            <Text style={{ ...meta, color: c.statusWarning }}>
              Không đọc được dữ liệu đã lưu của Radar. {settings.error}
            </Text>
            <View style={{ flexDirection: "row" }}>
              <Button theme={theme} onPress={() => void settings.reload()}>
                Thử lại
              </Button>
            </View>
          </View>
        )}
        {!!settings.saveError && (
          <Text
            accessibilityRole="alert"
            style={{ ...meta, color: c.statusWarning, margin: 12 }}
          >
            Không lưu được thay đổi, hãy thử lại. Chi tiết: {settings.saveError}
          </Text>
        )}
        {attention.length > 0 && (
          <>
            {sectionHeading("Cần bạn", attention.length)}
            {attention.map((row) => card(row, "top", row === best))}
          </>
        )}
        {loopsSection()}
        {projects.length > 0 && (
          <>
            {sectionHeading("Theo dự án", rows.length)}
            {projects.map(projectGroup)}
          </>
        )}
        {!rows.length && (
          <Text style={{ ...meta, padding: 16 }}>
            {loading
              ? "Đang tải phiên…"
              : filtering
                ? "Dự án này chưa có phiên nào."
                : "Chưa có phiên nào."}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
