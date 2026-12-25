import {
  useAgents,
  useHosts,
  usePaseo,
  useSettings,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  GIVE_HEAD,
  OPEN_ITEMS_KEY,
  cancelScan,
  closeByUser,
  giveLine,
  markGiven,
  openItems,
  readStore,
  requestScan,
  scanPrompt,
  toJson,
  waitsOnUser,
  type OpenItem,
  type OpenItemsStore,
} from "../shared/open-items.ts";
import { Composer, type Draft, isStale, versionOf } from "./composer";
import { ItemsPopup } from "./items";
import { SessionList, stuckOf, summaryOf } from "./list";
import { preferences } from "./preferences";
import {
  changedSince,
  compareRows,
  describe,
  groupOf,
  pruneRecords,
  previewText,
  sendReply,
} from "./radar";
import { blockedReason, title, type Row } from "./rows";
import { groupByProject, isBotSession, type ProjectGroup } from "./scope";
import { SessionWatcher, type Session } from "./session";
import { buildForest } from "./tree";
import { bodyStyle, Button, hoverOf, metaStyle, TARGET } from "./ui";

const omit = <T,>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

export function Radar({ theme, navigation }: PluginWorkspacePanelProps) {
  const toast = useToast();
  const paseo = usePaseo();
  const refs = useAgents({ where: (agent) => !isBotSession(agent) });
  const hosts = useHosts();
  const settings = useSettings(preferences);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [width, setWidth] = useState(0);
  const [tab, setTab] = useState<"session" | "project">("session");
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // The session whose open items are shown, and whether its hand-over message is being edited.
  const [popup, setPopup] = useState<{ key: string; giving: boolean } | null>(null);
  // The session with the message input open under its row.
  const [composing, setComposing] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // Ids of open items the user picked, by session.
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [sending, setSending] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const listRef = useRef<ScrollView>(null);

  const publish = useCallback((key: string, session: Session | null) => {
    setSessions((previous) => (session ? { ...previous, [key]: session } : omit(previous, key)));
  }, []);

  const c = theme.colors;
  const meta = metaStyle(c);
  const seen = settings.status === "ready" ? settings.values.seen : null;
  // Typing re-renders the panel, so sessions are only read again when they change.
  const allRows = useMemo(
    () =>
      refs
        .flatMap((ref): Row[] => {
          const session = sessions[ref.key];
          if (!session) return [];
          const signal = describe(session.agent, session.data);
          const loops = readStore(session.agent.metadata);
          const open = openItems(loops);
          const waiting = open.filter(waitsOnUser).length;
          // Items the agent recorded replace the prose "not verified" guess.
          const warning = !!signal.warning && !(signal.warningInferred && open.length);
          return [
            {
              ...session,
              signal,
              group: groupOf(signal, warning, waiting),
              warning,
              changed: !!seen && !!session.data && changedSince(ref.key, signal, seen),
              loops,
              open,
              waiting,
            },
          ];
        })
        .sort(compareRows),
    [refs, sessions, seen],
  );
  const projects = useMemo(
    () => groupByProject(allRows).sort((a, b) => a.label.localeCompare(b.label)),
    [allRows],
  );

  const projectMissing =
    projectKey !== null &&
    allRows.length === refs.length &&
    !projects.some((group) => group.key === projectKey);
  useEffect(() => {
    if (projectMissing) setProjectKey(null);
  }, [projectMissing]);
  const filtering = projectKey !== null;
  const rows = filtering ? allRows.filter((row) => row.projectKey === projectKey) : allRows;
  const forest = useMemo(() => buildForest(allRows), [allRows]);
  // A project filter shows only that project's sessions, so its branches are built without the rest.
  const shown = useMemo(
    () =>
      projectKey === null
        ? forest
        : buildForest(allRows.filter((row) => row.projectKey === projectKey)),
    [forest, allRows, projectKey],
  );
  // A branch belongs to the project of its top session.
  const branchProjects = useMemo(
    () =>
      groupByProject(
        shown.map((node) => ({
          node,
          agent: node.row.agent,
          project: node.row.project,
          projectKey: node.row.projectKey,
        })),
      ).map((group) => ({ ...group, rows: group.rows.map((item) => item.node) })),
    [shown],
  );
  const changes = rows.filter((row) => row.changed);
  const loading = allRows.length < refs.length || allRows.some((row) => row.loading);
  const current = popup && allRows.find((row) => row.agent.ref.key === popup.key);

  // Equally named projects on different hosts show their host.
  function projectLabel(group: Pick<ProjectGroup<unknown>, "label" | "hostId">) {
    if (projects.filter((item) => item.label === group.label).length < 2) return group.label;
    const host = hosts.find((item) => item.serverId === group.hostId)?.label || group.hostId;
    return `${group.label} · ${host}`;
  }

  async function markSeen(targets: Row[]) {
    if (settings.status !== "ready" || settings.saving) return;
    const next = { ...settings.values.seen };
    let any = false;
    for (const row of targets) {
      if (!row.changed || !row.data) continue;
      any = true;
      next[row.agent.ref.key] = {
        version: row.signal.checkpointVersion,
        state: row.signal.state,
        status: row.agent.status,
        at: row.data.details.at ?? row.signal.at,
      };
    }
    if (!any) return;
    await settings.save(
      { ...settings.values, seen: pruneRecords(next, 200, (value) => value.at || "") },
      settings.revision,
    );
  }

  function openRow(row: Row) {
    void markSeen([row]);
    if (!navigation) {
      toast.error("Bản Paseo này chưa hỗ trợ mở phiên từ Radar.");
      return;
    }
    navigation.openAgent({ agentId: row.agent.ref.id, serverId: row.agent.ref.hostId });
  }

  function compose(row: Row) {
    const key = row.agent.ref.key;
    if (composing === key) setComposing(null);
    // A kept draft stays reachable even when the session cannot take it now.
    else if (row.signal.canSend || drafts[key]?.text.trim()) setComposing(key);
    else toast.show(blockedReason(row));
  }

  function closePopup(key: string) {
    setPopup(null);
    // The selection only outlives the popup as part of a kept message.
    if (!drafts[key]?.text.trim()) setPicked((previous) => omit(previous, key));
  }

  function setDraftText(row: Row, text: string) {
    const key = row.agent.ref.key;
    setDrafts((previous) => {
      const existing = previous[key];
      // A message started over answers the session as it is now.
      if (existing?.text.trim()) return { ...previous, [key]: { ...existing, text } };
      if (!row.data) return previous;
      return { ...previous, [key]: { key, version: versionOf(row), text } };
    });
  }

  function dropDraft(key: string) {
    setDrafts((previous) => omit(previous, key));
    setPicked((previous) => omit(previous, key));
    setComposing((value) => (value === key ? null : value));
  }

  // The user looked at what changed and still wants to send the same message.
  function keepDraft(row: Row) {
    const key = row.agent.ref.key;
    setDrafts((previous) =>
      previous[key]
        ? { ...previous, [key]: { ...previous[key], version: versionOf(row) } }
        : previous,
    );
  }

  const pickedOf = (row: Row) => {
    const ids = picked[row.agent.ref.key] ?? [];
    return row.open.filter((item) => ids.includes(item.id));
  };

  // Adds one line per item that the draft does not name yet; the user's own edits stay.
  function addLines(row: Row, items: OpenItem[]) {
    const text = drafts[row.agent.ref.key]?.text.trimEnd() ?? "";
    const known = new Set(text.split("\n"));
    const lines = items.map(giveLine).filter((line) => !known.has(line));
    if (lines.length) setDraftText(row, [text.trim() ? text : GIVE_HEAD, ...lines].join("\n"));
  }

  // Picking only selects. Once a message is being written, it follows the selection.
  function pick(row: Row, items: OpenItem[], on: boolean) {
    const key = row.agent.ref.key;
    const ids = new Set(items.map((item) => item.id));
    const rest = pickedOf(row)
      .map((item) => item.id)
      .filter((id) => !ids.has(id));
    setPicked((previous) => ({ ...previous, [key]: on ? [...rest, ...ids] : rest }));
    const text = drafts[key]?.text ?? "";
    if (on) {
      if (popup?.giving) addLines(row, items);
    } else if (text) {
      const lines = new Set(items.map(giveLine));
      const left = text
        .split("\n")
        .filter((line) => !lines.has(line))
        .join("\n");
      setDraftText(row, !rest.length && left.trim() === GIVE_HEAD ? "" : left);
    }
  }

  // Writes the picked items into the message, which the user edits before sending.
  function give(row: Row) {
    if (!row.signal.canSend) return;
    addLines(row, pickedOf(row));
    setPopup({ key: row.agent.ref.key, giving: true });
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
      setWriting((value) => (value === key ? null : value));
    }
  }

  function closeItems(row: Row, items: OpenItem[]) {
    const ids = items.map((item) => item.id);
    if (pickedOf(row).some((item) => ids.includes(item.id))) pick(row, items, false);
    void updateLoops(row, (store, now) => (store ? closeByUser(store, ids, now) : null));
  }

  const stopScan = (row: Row) =>
    updateLoops(row, (store, now) => (store ? cancelScan(store, now) : null));

  async function scan(row: Row) {
    if (!row.data || !row.signal.canSend || sendingRef.current) return;
    if (!(await updateLoops(row, (store, now) => requestScan(store, now)))) return;
    try {
      await sendReply(
        paseo.agents.ref(row.agent.ref),
        row.data.details.version,
        scanPrompt(row.loops),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không gửi được yêu cầu rà.");
      void stopScan(row);
    }
  }

  // The session is re-read right before sending; a changed session rejects the send.
  async function send(row: Row) {
    const key = row.agent.ref.key;
    const draft = drafts[key];
    if (
      !draft?.text.trim() ||
      !row.signal.canSend ||
      isStale(row, draft) ||
      sendingRef.current
    )
      return;
    sendingRef.current = true;
    setSending(true);
    try {
      await sendReply(paseo.agents.ref(row.agent.ref), draft.version, draft.text);
      const given = pickedOf(row).map((item) => item.id);
      dropDraft(key);
      setPopup((value) => (value?.key === key ? null : value));
      if (given.length)
        void updateLoops(row, (store, now) => (store ? markGiven(store, given, now) : null));
      toast.show(
        row.agent.status === "running"
          ? `Đã xếp hàng tin cho ${title(row)}.`
          : `Đã gửi đến ${title(row)}.`,
        { variant: "success" },
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gửi thất bại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const folding = {
    folds,
    setFold: (key: string, folded: boolean) =>
      setFolds((previous) => ({ ...previous, [key]: folded })),
    expanded,
    setExpanded: (key: string, on: boolean) =>
      setExpanded((previous) => ({ ...previous, [key]: on })),
  };

  const selectedProject = projects.find((group) => group.key === projectKey);
  const projectName = selectedProject ? projectLabel(selectedProject) : "Tất cả dự án";
  const tabs = [
    { id: "session" as const, label: "Phiên", count: rows.length },
    { id: "project" as const, label: "Theo dự án", count: branchProjects.length },
  ];

  const settingsNotice = (
    <>
      {(settings.status === "error" || settings.status === "invalid") && (
        <View style={{ margin: 12, gap: 6, alignItems: "flex-start" }}>
          <Text role="alert" style={{ ...meta, color: c.statusWarning }}>
            Không đọc được dữ liệu đã lưu của Radar. {settings.error}
          </Text>
          <Button theme={theme} onPress={() => void settings.reload()}>
            Thử lại
          </Button>
        </View>
      )}
      {!!settings.saveError && (
        <Text role="alert" style={{ ...meta, color: c.statusWarning, margin: 12 }}>
          Không lưu được thay đổi, hãy thử lại. Chi tiết: {settings.saveError}
        </Text>
      )}
    </>
  );

  const narrow = width > 0 && width <= 380;
  const stuck = stuckOf(rows);
  const summary = (
    <Text numberOfLines={2} style={{ ...meta, fontVariant: ["tabular-nums"] }}>
      {summaryOf(rows).join(" · ") || (loading ? "Đang tải phiên…" : "Không có phiên nào cần bạn")}
      {stuck > 0 && (
        <>
          {" · "}
          <Text style={{ color: c.statusWarning, fontWeight: "700" }}>{`${stuck} có thể kẹt`}</Text>
        </>
      )}
    </Text>
  );
  const messaging = (row: Row) => ({
    theme,
    row,
    draft: drafts[row.agent.ref.key],
    sending,
    setText: (text: string) => setDraftText(row, text),
    keepDraft: () => keepDraft(row),
    send: () => void send(row),
  });
  // Shows what the user is answering, so the session does not have to be opened first.
  function inlineComposer(row: Row) {
    const key = row.agent.ref.key;
    const written = !!drafts[key]?.text.trim();
    return (
      <View
        style={{
          gap: 8,
          padding: 10,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 8,
          backgroundColor: c.surface1,
        }}
      >
        <Text numberOfLines={3} style={{ ...bodyStyle(c), color: c.foregroundMuted }}>
          <Text style={{ fontWeight: "700", color: c.foreground }}>Agent: </Text>
          {previewText(row.data?.details.answer || row.signal.summary)}
        </Text>
        <Composer
          {...messaging(row)}
          sendLabel="Gửi"
          leaveLabel={written ? "Xóa nháp" : "Hủy"}
          leave={() => dropDraft(key)}
        />
      </View>
    );
  }
  const listHeader = () => (
    <View style={{ paddingTop: 12, borderBottomWidth: 1, borderColor: c.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            role="heading"
            aria-level={1}
            style={{ color: c.foreground, fontSize: 16, fontWeight: "700" }}
          >
            Radar
          </Text>
          {!narrow && summary}
        </View>
        <Pressable
          role="button"
          aria-label={`Lọc theo dự án: ${projectName}`}
          aria-expanded={menu}
          onPress={() => setMenu(!menu)}
          style={(state) => ({
            maxWidth: 180,
            minHeight: TARGET,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: filtering ? c.statusSuccess : c.border,
            backgroundColor: hoverOf(state) || menu ? c.surface2 : "transparent",
          })}
        >
          <Icon
            name="FolderGit2"
            size={14}
            color={filtering ? c.statusSuccess : c.foregroundMuted}
          />
          <Text numberOfLines={1} style={{ fontSize: 13, color: c.foreground, flexShrink: 1 }}>
            {projectName}
          </Text>
          <Icon name={menu ? "ChevronUp" : "ChevronDown"} size={14} color={c.foregroundMuted} />
        </Pressable>
      </View>
      {narrow && <View style={{ paddingHorizontal: 12, paddingTop: 4 }}>{summary}</View>}
      {menu && (
        <ScrollView
          nestedScrollEnabled
          style={{
            maxHeight: 260,
            marginHorizontal: 12,
            marginTop: 8,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 8,
            backgroundColor: c.surface1,
          }}
          contentContainerStyle={{ padding: 4 }}
        >
          {[
            { key: null as string | null, label: "Tất cả dự án", count: allRows.length },
            ...projects.map((group) => ({
              key: group.key as string | null,
              label: projectLabel(group),
              count: group.rows.length,
            })),
          ].map((option) => {
            const active = option.key === projectKey;
            return (
              <Pressable
                key={option.key ?? "all"}
                role="button"
                accessibilityState={{ selected: active }}
                aria-label={`${option.label}, ${option.count} phiên${active ? ", đang chọn" : ""}`}
                onPress={() => {
                  setProjectKey(option.key);
                  setMenu(false);
                  listRef.current?.scrollTo({ y: 0, animated: false });
                }}
                style={(state) => ({
                  minHeight: TARGET,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: 8,
                  borderRadius: 6,
                  backgroundColor: active || hoverOf(state) ? c.surface2 : "transparent",
                })}
              >
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: c.foreground }}>
                  {option.label}
                </Text>
                <Text style={{ ...meta, fontVariant: ["tabular-nums"] }}>{option.count}</Text>
                <View style={{ width: 14 }}>
                  {active && <Icon name="Check" size={14} color={c.statusSuccess} />}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View role="tablist" style={{ flexDirection: "row", marginTop: 8 }}>
        {tabs.map(({ id, label, count }) => {
          const active = tab === id;
          return (
            <Pressable
              key={id}
              role="tab"
              aria-selected={active}
              onPress={() => {
                setTab(id);
                listRef.current?.scrollTo({ y: 0, animated: false });
              }}
              style={(state) => ({
                flex: 1,
                minHeight: Math.max(40, TARGET),
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                borderBottomWidth: 2,
                borderColor: active ? c.statusSuccess : "transparent",
                backgroundColor: hoverOf(state) && !active ? c.surface1 : "transparent",
              })}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: active ? "700" : "500",
                  color: active ? c.foreground : c.foregroundMuted,
                }}
              >
                {label}
              </Text>
              <Text style={{ ...meta, fontVariant: ["tabular-nums"] }}>{count}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <View
      style={{ flex: 1, backgroundColor: c.surface0 }}
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}
    >
      {refs.map((ref) => (
        <SessionWatcher
          key={ref.key}
          reference={ref}
          online={hosts.some((host) => host.serverId === ref.hostId && host.status === "online")}
          publish={publish}
        />
      ))}
      {listHeader()}
      {changes.length > 0 && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingLeft: 12,
            paddingRight: 4,
          }}
        >
          <Text numberOfLines={1} style={{ ...meta, flex: 1 }}>
            {changes.length} phiên có cập nhật
          </Text>
          <Button
            theme={theme}
            variant="ghost"
            disabled={settings.saving}
            onPress={() => void markSeen(changes)}
          >
            Đánh dấu đã xem
          </Button>
        </View>
      )}
      <ScrollView
        ref={listRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {settingsNotice}
        <SessionList
          theme={theme}
          forest={shown}
          projects={branchProjects}
          tab={tab}
          narrow={narrow}
          filtering={filtering}
          drafts={
            new Set(Object.values(drafts).flatMap((item) => (item.text.trim() ? [item.key] : [])))
          }
          {...folding}
          projectLabel={projectLabel}
          open={openRow}
          showItems={(row) => setPopup({ key: row.agent.ref.key, giving: false })}
          composing={composing}
          compose={compose}
          composer={inlineComposer}
        />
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
      {current && (
        <ItemsPopup
          {...messaging(current)}
          key={popup.key}
          narrow={narrow}
          picked={pickedOf(current)}
          giving={popup.giving}
          setGiving={(giving) => setPopup({ ...popup, giving })}
          writing={writing === popup.key}
          dismiss={() => closePopup(popup.key)}
          openSession={() => {
            closePopup(popup.key);
            openRow(current);
          }}
          pick={(items, on) => pick(current, items, on)}
          give={() => give(current)}
          close={(items) => closeItems(current, items)}
          scan={() => void scan(current)}
          stopScan={() => void stopScan(current)}
        />
      )}
    </View>
  );
}
