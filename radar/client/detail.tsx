import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { type RefObject, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, type View as NativeView, View } from "react-native";
import {
  closedItems,
  scanPending,
  type ItemKind,
  type OpenItem,
} from "../shared/open-items.ts";
import { Branch, type BranchProps } from "./branch";
import { previewText, stripRemoteImages } from "./radar";
import { blockedReason, lookOf, readingOf, title, type Row } from "./rows";
import type { Node, Peer } from "./tree";
import {
  bodyStyle,
  Bubble,
  Button,
  clock,
  type Colors,
  hoverOf,
  metaStyle,
  relativeTime,
  Spinner,
  TARGET,
  type Theme,
  tint,
} from "./ui";

export type Draft = { key: string; version: string; text: string };

const kindLook: Record<ItemKind, { label: string; icon: string; tone: keyof Colors }> = {
  ask: { label: "Chờ bạn chốt", icon: "MessageCircleQuestion", tone: "statusWarning" },
  blocked: { label: "Bị chặn", icon: "OctagonAlert", tone: "statusDanger" },
  verify: { label: "Chưa kiểm chứng", icon: "SearchCheck", tone: "statusWarning" },
  todo: { label: "Chưa làm", icon: "ListTodo", tone: "foreground" },
  propose: { label: "Agent đề xuất", icon: "Lightbulb", tone: "foregroundMuted" },
};

const filters: { id: string; label: string; kinds: ItemKind[] }[] = [
  { id: "mine", label: "Cần bạn", kinds: ["ask", "blocked"] },
  { id: "verify", label: "Chưa kiểm", kinds: ["verify"] },
  { id: "todo", label: "Chưa làm", kinds: ["todo"] },
  { id: "propose", label: "Đề xuất", kinds: ["propose"] },
];

// waiting: the agent has the request; failed: its turn ended without calling the tool.
function scanState(row: Row) {
  if (!scanPending(row.loops)) return null;
  const requested = Date.parse(row.loops!.scanRequestedAt!);
  const activity = Date.parse(row.agent.lastActivityAt ?? "");
  const working =
    row.signal.state === "running" || row.agent.status === "initializing" || !!row.data?.busy;
  return !working && activity > requested + 2000 ? "failed" : "waiting";
}

function scanNote(row: Row, failed: boolean) {
  const store = row.loops;
  if (failed)
    return "Agent chưa ghi việc treo qua tool. Host này có thể chưa chạy Radar, hoặc provider không hỗ trợ tool của plugin.";
  if (!store) return "Phiên này chưa có danh sách việc treo.";
  if (store.scanFinishedAt && store.scanFinishedAt === store.updatedAt)
    return `Rà lúc ${clock(store.scanFinishedAt)} · thêm ${store.scanAdded ?? 0} việc, đóng ${store.scanClosed ?? 0} việc`;
  const ago = relativeTime(store.updatedAt);
  return !ago || ago === "vừa xong" ? "Danh sách vừa cập nhật" : `Cập nhật ${ago} trước`;
}

export interface DetailProps
  extends Pick<BranchProps, "folds" | "setFold" | "expanded" | "setExpanded"> {
  theme: Theme;
  row: Row;
  narrow: boolean;
  // What changed since the user last looked, captured when the session was opened.
  change: string;
  // Where this session sits among the ones agents opened or messaged.
  node: Node<Row> | null;
  rows: readonly Row[];
  openRow: (row: Row) => void;
  backRef: RefObject<NativeView | null>;
  inputRef: RefObject<TextInput | null>;
  draft?: Draft;
  composing: boolean;
  // Picked items that are still open.
  picked: OpenItem[];
  sending: boolean;
  writing: boolean;
  back: () => void;
  openSession?: () => void;
  write: () => void;
  pick: (items: OpenItem[], on: boolean) => void;
  give: (items: OpenItem[]) => void;
  close: (items: OpenItem[]) => void;
  scan: () => void;
  stopScan: () => void;
  setText: (text: string) => void;
  keepDraft: () => void;
  dropDraft: () => void;
  send: () => void;
}

export function SessionDetail(props: DetailProps) {
  const { theme, row, picked } = props;
  const [filter, setFilter] = useState<string | null>(null);
  const [itemOpen, setItemOpen] = useState<string | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const c = theme.colors;
  const meta = metaStyle(c);
  const look = lookOf(row);
  const reading = readingOf(row);
  const progress = row.data?.details.answer || row.data?.details.progress || row.signal.summary;
  const time = relativeTime(row.signal.at);
  const canSend = row.signal.canSend;
  const pickedIds = new Set(picked.map((item) => item.id));

  const free = row.open.filter((item) => !item.givenAt);
  const chips = [
    ...filters.map(({ id, label, kinds }) => ({
      id,
      label,
      items: kinds.flatMap((kind) => free.filter((item) => item.kind === kind)),
    })),
    { id: "given", label: "Đã giao", items: row.open.filter((item) => item.givenAt) },
    { id: "closed", label: "Đã đóng", items: closedItems(row.loops) },
  ].filter((chip) => chip.items.length);
  const active = chips.find((chip) => chip.id === filter) ?? chips[0];
  const allPicked = !!active?.items.every((item) => pickedIds.has(item.id));

  const hint =
    canSend || row.error
      ? ""
      : row.data || row.signal.native || row.agent.status === "closed"
        ? blockedReason(row)
        : "";
  const scanning = scanState(row);

  function itemRow(item: OpenItem) {
    const on = pickedIds.has(item.id);
    const shown = itemOpen === item.id;
    const kind = kindLook[item.kind];
    return (
      <View
        key={item.id}
        style={{
          marginHorizontal: 4,
          borderRadius: 6,
          backgroundColor: on ? (tint(c.accent, 0.28) ?? c.surface2) : "transparent",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <Pressable
            role="checkbox"
            aria-checked={on}
            aria-label={`Chọn: ${item.title}`}
            disabled={props.sending}
            onPress={() => props.pick([item], !on)}
            style={{
              width: Math.max(34, TARGET),
              minHeight: Math.max(34, TARGET),
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: 18,
                height: 18,
                borderRadius: 5,
                borderWidth: 1.5,
                alignItems: "center",
                justifyContent: "center",
                borderColor: on ? c.accent : c.foregroundMuted,
                backgroundColor: on ? c.accent : "transparent",
              }}
            >
              {on && <Icon name="Check" size={12} color={c.accentForeground} />}
            </View>
          </Pressable>
          <Pressable
            role="button"
            aria-expanded={shown}
            onPress={() => setItemOpen(shown ? null : item.id)}
            style={(state) => ({
              flex: 1,
              minWidth: 0,
              minHeight: Math.max(34, TARGET),
              flexDirection: "row",
              alignItems: shown ? "flex-start" : "center",
              gap: 6,
              paddingVertical: 7,
              paddingRight: 8,
              borderRadius: 6,
              backgroundColor: hoverOf(state) && !on ? c.surface1 : "transparent",
            })}
          >
            {active?.id === "mine" && (
              <View style={{ paddingTop: shown ? 3 : 0 }}>
                <Icon name={kind.icon} size={14} color={c[kind.tone]} />
              </View>
            )}
            <Text
              numberOfLines={shown ? undefined : 1}
              style={{ ...bodyStyle(c), flex: 1, minWidth: 0 }}
            >
              {item.title}
            </Text>
            <View style={{ paddingTop: shown ? 3 : 0 }}>
              <Icon
                name={shown ? "ChevronUp" : "ChevronDown"}
                size={13}
                color={c.foregroundMuted}
              />
            </View>
          </Pressable>
        </View>
        {shown && (
          <View
            style={{ paddingLeft: Math.max(34, TARGET), paddingRight: 8, paddingBottom: 10, gap: 6 }}
          >
            <Text style={meta}>
              <Text style={{ fontWeight: "700", color: c[kind.tone] }}>{kind.label}</Text>
              {item.givenAt ? ` · Đã giao lúc ${clock(item.givenAt)}` : ""}
            </Text>
            {!!item.detail && <Markdown>{stripRemoteImages(item.detail)}</Markdown>}
            <View style={{ flexDirection: "row", gap: 4 }}>
              <Button
                theme={theme}
                icon="MessageSquare"
                label={`${item.givenAt ? "Giao lại" : "Giao"}: ${item.title}`}
                disabled={props.sending || !canSend}
                onPress={() => props.give([item])}
              >
                {item.givenAt ? "Giao lại" : "Giao"}
              </Button>
              <Button
                theme={theme}
                variant="ghost"
                label={`Đóng việc: ${item.title}`}
                disabled={props.sending || props.writing}
                onPress={() => props.close([item])}
              >
                Đóng
              </Button>
            </View>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          paddingHorizontal: 12,
          paddingVertical: 10,
          gap: 8,
          borderBottomWidth: 1,
          borderColor: c.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
          <Pressable
            ref={props.backRef}
            role="button"
            aria-label="Quay lại danh sách"
            onPress={props.back}
            style={(state) => ({
              width: TARGET,
              height: TARGET,
              marginLeft: -8,
              marginTop: (22 - TARGET) / 2,
              borderRadius: 6,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: hoverOf(state) ? c.surface2 : "transparent",
            })}
          >
            <Icon name="ChevronLeft" size={18} color={c.foreground} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text
              role="heading"
              aria-level={2}
              numberOfLines={2}
              style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: c.foreground }}
            >
              {title(row)}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {look.icon === "LoaderCircle" ? (
                <Spinner color={c[look.tone]} background={look.background} />
              ) : (
                <Icon name={look.icon} size={14} color={c[look.tone]} />
              )}
              <Text style={{ ...meta, fontWeight: "700", color: c[look.tone] }}>{look.label}</Text>
            </View>
            <Text numberOfLines={2} style={meta}>
              {row.project} › {row.workspace}
              {time ? ` · ${time}` : ""}
            </Text>
            {!!props.change && (
              <Text style={{ ...meta, fontWeight: "600", color: c.statusSuccess }}>
                {props.change}
              </Text>
            )}
          </View>
        </View>
        {(!!props.openSession || canSend) && (
          <View style={{ flexDirection: "row", gap: 8, paddingLeft: TARGET - 4 }}>
            {!!props.openSession && (
              <Button
                theme={theme}
                variant="primary"
                icon="ExternalLink"
                label={`Mở phiên ${title(row)}`}
                onPress={props.openSession}
              >
                Mở phiên
              </Button>
            )}
            {canSend && (
              <Button
                theme={theme}
                icon="MessageSquare"
                label={`Nhắn cho ${title(row)}`}
                disabled={props.sending}
                onPress={props.write}
              >
                Nhắn
              </Button>
            )}
          </View>
        )}
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 12 }}
        stickyHeaderIndices={active ? [1] : undefined}
      >
        <View>
          <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6, gap: 8 }}>
            <Bubble theme={theme} label={look.heading} text={reading} />
            {!!hint && <Text style={meta}>{hint}</Text>}
            {!!row.error && (
              <Text selectable role="alert" style={{ ...meta, color: c.statusWarning }}>
                {row.error}
              </Text>
            )}
            <Pressable
              role="button"
              aria-expanded={contextOpen}
              onPress={() => setContextOpen(!contextOpen)}
              style={(state) => ({
                alignSelf: "flex-start",
                minHeight: TARGET,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingRight: 8,
                borderRadius: 6,
                backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
              })}
            >
              <Icon
                name={contextOpen ? "ChevronDown" : "ChevronRight"}
                size={14}
                color={c.foregroundMuted}
              />
              <Text style={meta}>
                <Text style={{ fontWeight: "600" }}>Ngữ cảnh</Text> · tiến độ, yêu cầu
              </Text>
            </Pressable>
            {contextOpen && (
              <>
                <Bubble
                  mine
                  theme={theme}
                  label="Yêu cầu"
                  text={row.data?.details.goal || "Chưa thấy yêu cầu trong lịch sử gần đây."}
                />
                {progress === reading ? (
                  <Text style={meta}>Tiến độ mới nhất là nội dung ở trên.</Text>
                ) : (
                  <Bubble theme={theme} label="Tiến độ" text={progress} />
                )}
              </>
            )}
          </View>
          <Coordination {...props} />
        </View>
        <View>
          {!!active && (
            <View
              role="tablist"
              aria-label="Loại việc treo"
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: props.narrow ? 4 : 6,
                paddingHorizontal: 12,
                paddingVertical: props.narrow ? 6 : 10,
                borderTopWidth: 1,
                borderBottomWidth: 1,
                borderColor: c.border,
                backgroundColor: c.surface0,
              }}
            >
              {chips.map((chip) => {
                const on = chip === active;
                const count = chip.items.filter((item) => pickedIds.has(item.id)).length;
                return (
                  <Pressable
                    key={chip.id}
                    role="tab"
                    aria-selected={on}
                    onPress={() => {
                      setFilter(chip.id);
                      setItemOpen(null);
                    }}
                    style={(state) => ({
                      minHeight: TARGET,
                      justifyContent: "center",
                      paddingHorizontal: props.narrow ? 8 : 11,
                      borderRadius: TARGET / 2,
                      backgroundColor: on ? c.foreground : c.surface2,
                      opacity: hoverOf(state) && !on ? 0.8 : 1,
                    })}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: on ? "700" : "500",
                        fontVariant: ["tabular-nums"],
                        color: on ? c.surface0 : c.foreground,
                      }}
                    >
                      {chip.label} {chip.items.length}
                      {count ? ` · ${count} đã chọn` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
        <View style={{ paddingVertical: 4 }}>
          {!!active &&
            active.id !== "closed" &&
            active.id !== "given" &&
            active.items.length > 1 && (
              <View style={{ alignItems: "flex-end", paddingHorizontal: 8 }}>
                <Button
                  theme={theme}
                  variant="ghost"
                  disabled={props.sending}
                  onPress={() => props.pick(active.items, !allPicked)}
                >
                  {allPicked ? "Bỏ chọn tất cả" : `Chọn cả ${active.items.length} việc`}
                </Button>
              </View>
            )}
          {active?.id === "closed"
            ? active.items.map((item) => (
                <View
                  key={item.id}
                  style={{
                    flexDirection: "row",
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                  }}
                >
                  <Text
                    style={{
                      ...bodyStyle(c),
                      flex: 1,
                      color: c.foregroundMuted,
                      textDecorationLine: "line-through",
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text style={{ ...meta, lineHeight: 19 }}>
                    {item.closedBy === "user" ? "bạn đóng" : "agent làm xong"}
                  </Text>
                </View>
              ))
            : active?.items.map(itemRow)}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 }}>
          {scanning === "waiting" ? (
            <>
              <Spinner color={c.statusSuccess} />
              <Text style={{ ...meta, flex: 1 }}>Đang nhờ agent rà toàn phiên…</Text>
              <Button theme={theme} variant="ghost" onPress={props.stopScan}>
                Hủy
              </Button>
            </>
          ) : (
            <>
              <Text
                style={{
                  ...meta,
                  flex: 1,
                  color: scanning === "failed" ? c.statusWarning : c.foregroundMuted,
                }}
              >
                {scanNote(row, scanning === "failed")}
                {row.signal.state === "running" ? " · Agent đang chạy, rà khi agent rảnh" : ""}
              </Text>
              <Button
                theme={theme}
                variant="ghost"
                icon="ScanLine"
                label={`Rà việc treo của ${title(row)}`}
                disabled={props.sending || props.writing || !canSend}
                onPress={props.scan}
              >
                {scanning === "failed" ? "Thử lại" : "Rà việc treo"}
              </Button>
            </>
          )}
        </View>
      </ScrollView>
      <Dock {...props} />
    </View>
  );
}

const MESSAGES = 3;

// The branch this session belongs to, and the last messages between it and other sessions.
function Coordination(props: DetailProps) {
  const { theme, row, rows, node } = props;
  const c = theme.colors;
  const meta = metaStyle(c);
  const { ref, parentAgent } = row.agent;
  const find = (id: string, hostId: string) =>
    rows.find((item) => item.agent.ref.id === id && item.agent.ref.hostId === hostId);
  const orphan = !!parentAgent && !find(parentAgent.id, parentAgent.hostId);
  let root = node;
  while (root?.parent) root = root.parent;

  const messages: { key: string; label: string; name: string; other?: Row; peer: Peer }[] = [
    ...row.peers.map((peer) => {
      const other = find(peer.id, peer.hostId);
      return {
        key: `from|${peer.hostId}|${peer.id}`,
        label: "Nhận từ",
        name: other ? title(other) : peer.title || "phiên không có trong Radar",
        other,
        peer,
      };
    }),
    ...rows.flatMap((other) =>
      other.peers
        .filter((peer) => peer.id === ref.id && peer.hostId === ref.hostId)
        .map((peer) => ({
          key: `to|${other.agent.ref.key}`,
          label: "Gửi đến",
          name: title(other),
          other,
          peer,
        })),
    ),
  ]
    .sort((a, b) => b.peer.at.localeCompare(a.peer.at))
    .slice(0, MESSAGES);
  const tree = root && root.children.length > 0 ? root : null;
  if (!tree && !orphan && !messages.length) return null;

  const heading = (text: string) => (
    <Text
      role="heading"
      aria-level={3}
      style={{ ...meta, fontWeight: "600", paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}
    >
      {text}
    </Text>
  );
  return (
    <View style={{ paddingBottom: 6 }}>
      {(!!tree || orphan) && heading(tree ? `Điều phối · ${tree.members.length} phiên` : "Điều phối")}
      {orphan && (
        <Text style={{ ...meta, paddingHorizontal: 12, paddingBottom: 4 }}>
          Được mở từ một phiên đã lưu trữ hoặc không có trong Radar.
        </Text>
      )}
      {!!tree && (
        <Branch
          theme={theme}
          node={tree}
          place="detail"
          tab="session"
          narrow={props.narrow}
          drafts={noDrafts}
          current={ref.key}
          folds={props.folds}
          setFold={props.setFold}
          expanded={props.expanded}
          setExpanded={props.setExpanded}
          open={props.openRow}
        />
      )}
      {messages.length > 0 && heading("Tin nhắn giữa các phiên")}
      {messages.map(({ key, label, name, other, peer }) => (
        <Pressable
          key={key}
          role={other ? "button" : undefined}
          disabled={!other}
          onPress={() => other && props.openRow(other)}
          style={(state) => ({
            minHeight: TARGET,
            paddingHorizontal: 12,
            paddingVertical: 6,
            backgroundColor: other && hoverOf(state) ? c.surface1 : "transparent",
          })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ ...meta, flexShrink: 0 }}>{label}</Text>
            <Text
              numberOfLines={1}
              style={{ ...bodyStyle(c), flex: 1, minWidth: 0, fontWeight: "600" }}
            >
              {name}
            </Text>
            <Text style={{ ...meta, flexShrink: 0 }}>{relativeTime(peer.at)}</Text>
          </View>
          <Text numberOfLines={2} style={{ ...bodyStyle(c), color: c.foregroundMuted }}>
            {previewText(peer.text).slice(0, 300)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
const noDrafts: ReadonlySet<string> = new Set();

// Stays outside the scroll area, so the action is in reach however long the list is.
function Dock(props: DetailProps) {
  const { theme, row, picked, draft, sending } = props;
  const [focused, setFocused] = useState(false);
  const [height, setHeight] = useState(0);
  const c = theme.colors;
  const meta = metaStyle(c);
  const canSend = row.signal.canSend;
  const frame = {
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface1,
  };
  if (!props.composing && !draft?.text.trim()) {
    if (!picked.length) return null;
    return (
      <View style={frame}>
        {!canSend && <Text style={meta}>{blockedReason(row)}</Text>}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Button theme={theme} variant="ghost" onPress={() => props.pick(picked, false)}>
            Bỏ chọn
          </Button>
          <View style={{ flex: 1 }} />
          <Button
            theme={theme}
            label={`Đóng ${picked.length} việc`}
            disabled={props.writing}
            onPress={() => props.close(picked)}
          >
            Đóng {picked.length}
          </Button>
          <Button
            theme={theme}
            variant="primary"
            icon="MessageSquare"
            disabled={!canSend}
            onPress={() => props.give([])}
          >
            Giao {picked.length} việc
          </Button>
        </View>
      </View>
    );
  }
  const changed = !!draft && !!row.data && row.data.details.version !== draft.version;
  const ready = canSend && !changed && !sending && !!draft?.text.trim();
  return (
    <View style={frame}>
      <Text numberOfLines={1} style={meta}>
        Gửi đến <Text style={{ fontWeight: "600", color: c.foreground }}>{title(row)}</Text>
      </Text>
      <TextInput
        ref={props.inputRef}
        multiline
        autoFocus={props.composing}
        value={draft?.text ?? ""}
        editable={!sending}
        aria-label={`Tin nhắn gửi đến ${title(row)}`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={props.setText}
        onContentSizeChange={(event) =>
          setHeight(Math.ceil(event.nativeEvent.contentSize.height))
        }
        onKeyPress={(event) => {
          const native = event.nativeEvent as {
            key: string;
            ctrlKey?: boolean;
            metaKey?: boolean;
          };
          if (native.key === "Enter" && (native.ctrlKey || native.metaKey)) {
            (event as { preventDefault?: () => void }).preventDefault?.();
            if (ready) props.send();
          }
        }}
        placeholder="Nhắn cho agent… (Ctrl+Enter để gửi)"
        placeholderTextColor={c.foregroundMuted}
        style={{
          color: c.foreground,
          fontSize: 14,
          lineHeight: 20,
          height: Math.min(180, Math.max(60, height + 2)),
          padding: 10,
          borderWidth: 1,
          borderColor: focused ? c.statusSuccess : (tint(c.foreground, 0.4) ?? c.border),
          borderRadius: 8,
          backgroundColor: c.surface2,
          textAlignVertical: "top",
        }}
      />
      {(!canSend || changed) && (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <Text role="alert" style={{ ...meta, flexShrink: 1, color: c.statusWarning }}>
            {canSend
              ? "Phiên vừa có hoạt động mới. Xem lại nội dung ở trên trước khi gửi."
              : blockedReason(row)}
          </Text>
          {canSend && (
            <Button theme={theme} onPress={props.keepDraft}>
              Đã xem, giữ nháp
            </Button>
          )}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Button theme={theme} variant="ghost" disabled={sending} onPress={props.dropDraft}>
          {draft?.text.trim() ? "Xóa nháp" : "Hủy"}
        </Button>
        <View style={{ flex: 1 }} />
        <Button
          theme={theme}
          variant="primary"
          label={`Gửi đến ${title(row)} (Ctrl+Enter)`}
          disabled={!ready}
          onPress={props.send}
        >
          {sending ? "Đang gửi…" : picked.length ? `Gửi ${picked.length} việc` : "Gửi"}
        </Button>
      </View>
    </View>
  );
}
