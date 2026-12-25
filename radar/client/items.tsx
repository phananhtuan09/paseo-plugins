import { Icon, Markdown, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  closedItems,
  scanPending,
  type ItemKind,
  type OpenItem,
} from "../shared/open-items.ts";
import { Composer, type ComposerProps } from "./composer";
import { stripRemoteImages } from "./radar";
import { blockedReason, title, type Row } from "./rows";
import {
  bodyStyle,
  Button,
  clock,
  type Colors,
  hoverOf,
  metaStyle,
  relativeTime,
  Spinner,
  TARGET,
  tint,
} from "./ui";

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

export interface ItemsProps extends Omit<ComposerProps, "sendLabel" | "leaveLabel" | "leave"> {
  narrow: boolean;
  // Picked items that are still open.
  picked: OpenItem[];
  // The user is editing the message that hands the picked items over.
  giving: boolean;
  setGiving: (on: boolean) => void;
  writing: boolean;
  openSession: () => void;
  pick: (items: OpenItem[], on: boolean) => void;
  give: () => void;
  close: (items: OpenItem[]) => void;
  scan: () => void;
  stopScan: () => void;
}

export function ItemsPopup({ dismiss, ...props }: ItemsProps & { dismiss: () => void }) {
  return (
    <Modal
      title={`Việc treo · ${title(props.row)}`}
      open
      onOpenChange={(open) => !open && dismiss()}
    >
      <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, gap: 0 }}>
        <Items {...props} />
      </Modal.Content>
    </Modal>
  );
}

function Items(props: ItemsProps) {
  const { theme, row, picked } = props;
  const [filter, setFilter] = useState<string | null>(null);
  const [itemOpen, setItemOpen] = useState<string | null>(null);
  const c = theme.colors;
  const meta = metaStyle(c);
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
          </View>
        )}
      </View>
    );
  }

  // A review needs the agent to be free; it reports back in the same turn.
  const working = row.signal.state === "running";

  return (
    <View style={{ flexShrink: 1, minHeight: 0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          borderBottomWidth: 1,
          borderColor: c.border,
        }}
      >
        {!!active && (
          <View
            role="tablist"
            aria-label="Loại việc treo"
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: props.narrow ? 4 : 6,
              paddingLeft: 12,
              paddingVertical: props.narrow ? 6 : 10,
              flex: 1,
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
        {!active && <View style={{ flex: 1 }} />}
        <View style={{ paddingHorizontal: 8, paddingVertical: props.narrow ? 6 : 10 }}>
          <Button
            theme={theme}
            variant="ghost"
            icon="ExternalLink"
            label={`Mở phiên ${title(row)}`}
            onPress={props.openSession}
          >
            Mở phiên
          </Button>
        </View>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flexShrink: 1, maxHeight: 420 }}
        contentContainerStyle={{ paddingBottom: 8 }}
      >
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
        {!active && (
          <Text
            style={{ ...bodyStyle(c), color: c.foregroundMuted, padding: 20, textAlign: "center" }}
          >
            Phiên này chưa có việc treo nào được ghi lại.
          </Text>
        )}
      </ScrollView>
      <View
        style={{
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderTopWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface1,
        }}
      >
        {props.giving ? (
          <Composer
            {...props}
            sendLabel={picked.length ? `Gửi ${picked.length} việc` : "Gửi"}
            leaveLabel="Quay lại"
            leave={() => props.setGiving(false)}
          />
        ) : picked.length ? (
          <>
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
                onPress={props.give}
              >
                Giao {picked.length} việc
              </Button>
            </View>
          </>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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
                  {working ? " · Agent đang chạy, rà khi agent rảnh" : ""}
                </Text>
                <Button
                  theme={theme}
                  variant="ghost"
                  icon="ScanLine"
                  label={`Rà việc treo của ${title(row)}`}
                  disabled={props.sending || props.writing || !canSend || working}
                  onPress={props.scan}
                >
                  {scanning === "failed" ? "Thử lại" : "Rà việc treo"}
                </Button>
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
