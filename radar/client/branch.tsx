import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { ReactNode } from "react";
import { blockedReason, lookOf, previewOf, title, type Row } from "./rows";
import type { Node } from "./tree";
import { hint, hoverOf, metaStyle, relativeTime, Spinner, TARGET, type Theme, tint } from "./ui";

const CHILD_CAP = 4;
// The status icon is 16 wide and centered here, so the lines meet it.
const ICON_Y = 16;
const LINE = 1.5;

export interface BranchProps {
  theme: Theme;
  tab: "session" | "project";
  narrow: boolean;
  drafts: ReadonlySet<string>;
  folds: Record<string, boolean>;
  setFold: (key: string, folded: boolean) => void;
  expanded: Record<string, boolean>;
  setExpanded: (key: string, expanded: boolean) => void;
  open: (row: Row) => void;
  showItems: (row: Row) => void;
  // The session being answered, and the message input shown under its row.
  composing: string | null;
  compose: (row: Row) => void;
  composer: (row: Row) => ReactNode;
}

type Guide = "line" | "none" | "tee" | "end";

function Guides({
  theme,
  narrow,
  guides,
  dashed,
}: Pick<BranchProps, "theme" | "narrow"> & { guides: Guide[]; dashed?: boolean }) {
  const color = tint(theme.colors.foreground, 0.32) ?? theme.colors.border;
  const width = narrow ? 16 : 20;
  return guides.map((guide, index) => {
    const own = guide === "tee" || guide === "end";
    // Dashes are drawn as blocks because native platforms cannot dash a single border.
    const gaps = dashed && own;
    return (
      <View key={index} style={{ width }}>
        {(guide === "line" || guide === "tee") && (
          <View
            style={{ position: "absolute", left: 7, top: 0, bottom: 0, width: LINE, backgroundColor: color }}
          />
        )}
        {guide === "end" &&
          (gaps ? [0, 6, 12] : [0]).map((top) => (
            <View
              key={top}
              style={{
                position: "absolute",
                left: 7,
                top,
                height: gaps ? 3 : ICON_Y + LINE,
                width: LINE,
                backgroundColor: color,
              }}
            />
          ))}
        {own &&
          (gaps ? [7, 13] : [7]).map((left) => (
            <View
              key={left}
              style={{
                position: "absolute",
                left,
                top: ICON_Y,
                width: gaps ? 3 : width - 10,
                height: LINE,
                backgroundColor: color,
              }}
            />
          ))}
      </View>
    );
  });
}

// One session and everything it handed work to.
export function Branch(props: BranchProps & { node: Node<Row>; guides?: Guide[] }) {
  const { theme, node } = props;
  const guides = props.guides ?? [];
  const c = theme.colors;
  const id = `session|${node.row.agent.ref.key}`;
  const folded = !!props.folds[id];
  const full = !!props.expanded[id];
  const { children } = node;
  // Sessions that need the user or may be stuck are never cut.
  const cap = Math.max(
    CHILD_CAP,
    children.findLastIndex((child) => child.group === "need" || child.signal.stuck) + 1,
  );
  const long = children.length > cap + 1;
  // A session being answered stays visible in its branch.
  const shown =
    long && !full
      ? children.filter(
          (child, index) =>
            index < cap || child.members.some((row) => row.agent.ref.key === props.composing),
        )
      : children;
  const inner = guides.map((guide): Guide =>
    guide === "tee" || guide === "line" ? "line" : "none",
  );
  return (
    <>
      <SessionRow
        {...props}
        guides={guides}
        folded={folded}
        toggle={() => props.setFold(id, !folded)}
      />
      {props.composing === node.row.agent.ref.key && (
        <View style={{ flexDirection: "row", paddingHorizontal: 12 }}>
          <Guides
            theme={theme}
            narrow={props.narrow}
            guides={children.length && !folded ? [...inner, "line"] : inner}
          />
          <View style={{ flex: 1, minWidth: 0, paddingTop: 2, paddingBottom: 10 }}>
            {props.composer(node.row)}
          </View>
        </View>
      )}
      {!folded &&
        shown.map((child, index) => (
          <Branch
            key={child.row.agent.ref.key}
            {...props}
            node={child}
            guides={[...inner, !long && index === shown.length - 1 ? "end" : "tee"]}
          />
        ))}
      {!folded && long && (
        <View style={{ flexDirection: "row", paddingHorizontal: 12 }}>
          <Guides theme={theme} narrow={props.narrow} guides={[...inner, "end"]} />
          <Pressable
            role="button"
            aria-expanded={full}
            onPress={() => props.setExpanded(id, !full)}
            style={(state) => ({
              flex: 1,
              minHeight: TARGET,
              paddingVertical: 7,
              paddingLeft: 4,
              borderRadius: 6,
              backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
            })}
          >
            <Text style={{ fontSize: 13, fontWeight: "500", color: c.foregroundMuted }}>
              {full ? "Thu gọn" : `Xem thêm ${children.length - shown.length} phiên con`}
            </Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

function SessionRow({
  theme,
  node,
  tab,
  narrow,
  drafts,
  open,
  showItems,
  composing,
  compose,
  guides,
  folded,
  toggle,
}: BranchProps & { node: Node<Row>; guides: Guide[]; folded: boolean; toggle: () => void }) {
  const { row, parent, children } = node;
  const c = theme.colors;
  const meta = metaStyle(c);
  // The title gives way first; project names, counts and times stay whole.
  const tail = { ...meta, flexShrink: 0 };
  const key = row.agent.ref.key;
  const look = lookOf(row);
  const byProject = tab === "project";
  const need = row.group === "need";
  const reason = need || !!row.signal.stuck;
  const draft = composing !== key && drafts.has(key);
  const fresh = row.changed;
  const name = title(row);
  const time = relativeTime(row.signal.at);
  // A folded branch still says how many hidden sessions need the user or may be stuck.
  const inside = folded ? node.members.filter((item) => item !== row) : [];
  const hiddenNeed = inside.filter((item) => item.group === "need").length;
  const hiddenStuck = inside.filter((item) => item.signal.stuck).length;
  const hidden = hiddenNeed
    ? `${hiddenNeed} cần bạn`
    : hiddenStuck
      ? `${hiddenStuck} có thể kẹt`
      : "";
  const { waiting } = row;
  // Items already handed to the agent need no attention here.
  const items = row.open.filter((item) => !item.givenAt).length;
  const itemsLabel = waiting
    ? `${waiting} việc chờ bạn`
    : items
      ? `${items} việc treo`
      : "Chưa có việc treo";
  const blocked = row.signal.canSend ? "" : blockedReason(row);
  // A nested session names its project only when it differs from its parent's.
  const project =
    !narrow &&
    !hidden &&
    (parent ? parent.row.projectKey !== row.projectKey : !byProject && !need);
  // These sessions sit in "Chờ xem" only because of their waiting items.
  const forItems =
    row.group === "wait" &&
    !row.warning &&
    !row.signal.finished &&
    (row.signal.state === "idle" || row.signal.state === "done");
  // The icon already tells the status, so the words go when the actions need the space.
  const end = narrow
    ? ""
    : byProject && !reason
      ? (look.short ?? look.label)
      : row.group === "run"
        ? ""
        : time;
  const action = (state: { pressed: boolean }, on = false) => ({
    minWidth: TARGET,
    height: Math.max(32, TARGET),
    marginTop: 1,
    paddingHorizontal: 7,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    borderRadius: 6,
    backgroundColor: hoverOf(state) || on ? c.surface2 : "transparent",
  });
  return (
    <View
      style={{
        flexDirection: "row",
        paddingLeft: 12,
        paddingRight: 6,
      }}
    >
      <Guides theme={theme} narrow={narrow} guides={guides} dashed={node.via === "message"} />
      <Pressable
        ref={hint("Mở phiên trong Paseo")}
        role="button"
        aria-label={[
          `Mở phiên ${name}`,
          look.label,
          row.signal.stuck || row.signal.slow,
          parent
            ? `${node.via === "message" ? "nhận tin từ" : "phiên con của"} ${title(parent.row)}`
            : "",
          row.project,
          draft ? "có nháp chưa gửi" : "",
          fresh ? "có cập nhật mới" : "",
          row.error,
          time,
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={() => open(row)}
        style={(state) => ({
          flex: 1,
          minWidth: 0,
          minHeight: Math.max(34, TARGET),
          paddingVertical: 6,
          flexDirection: "row",
          gap: 8,
          borderRadius: 6,
          backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
        })}
      >
        {children.length > 0 && !folded && (
          <View
            style={{
              position: "absolute",
              left: 7,
              top: 27,
              bottom: 0,
              width: LINE,
              backgroundColor: tint(c.foreground, 0.32) ?? c.border,
            }}
          />
        )}
        <View
          ref={hint(look.label)}
          style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}
        >
          {look.icon === "LoaderCircle" ? (
            <Spinner color={c[look.tone]} size={15} background={look.background} />
          ) : (
            <Icon name={forItems ? "ListTodo" : look.icon} size={15} color={c[look.tone]} />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ minHeight: 20, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: 14,
                lineHeight: 20,
                // Like unread mail: changed sessions are bold, seen ones step back.
                fontWeight: fresh ? "700" : "400",
                color: fresh ? c.foreground : (tint(c.foreground, 0.75) ?? c.foreground),
              }}
            >
              {name}
            </Text>
            {node.via === "message" && !narrow && (
              <Text numberOfLines={1} style={tail}>
                nhận tin
              </Text>
            )}
            {project && (
              <Text numberOfLines={1} style={{ ...tail, maxWidth: "60%" }}>
                {row.project}
              </Text>
            )}
            <View style={{ flex: 1 }} />
            {!!row.error && <Icon name="CloudOff" size={13} color={c.statusWarning} />}
            {draft && <Text style={tail}>Nháp</Text>}
            {!!end && (
              <Text numberOfLines={1} style={tail}>
                {end}
              </Text>
            )}
          </View>
          {!!row.signal.slow && (
            <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 19, color: c.foregroundMuted }}>
              {row.signal.slow}
            </Text>
          )}
          {reason && (
            <Text
              numberOfLines={1}
              style={{ fontSize: 13, lineHeight: 19, color: c.foregroundMuted }}
            >
              <Text style={{ fontWeight: "700", color: c[look.tone] }}>{look.reason}</Text>
              {` · ${previewOf(row)}`}
            </Text>
          )}
        </View>
      </Pressable>
      {children.length > 0 && (
        <Pressable
          role="button"
          aria-expanded={!folded}
          aria-label={`${children.length} phiên con của ${name}${hidden ? `, ${hidden}` : ""}`}
          onPress={toggle}
          style={(state) => ({
            minWidth: Math.max(36, TARGET),
            height: Math.max(32, TARGET),
            marginLeft: 4,
            paddingHorizontal: 6,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 3,
            borderRadius: 6,
            backgroundColor: hoverOf(state) ? c.surface2 : "transparent",
          })}
        >
          <Text
            numberOfLines={1}
            style={{
              ...tail,
              fontVariant: ["tabular-nums"],
              ...(hidden ? { fontWeight: "700", color: c.statusWarning } : {}),
            }}
          >
            {hidden || children.length}
          </Text>
          <Icon
            name={folded ? "ChevronRight" : "ChevronDown"}
            size={13}
            color={hidden ? c.statusWarning : c.foregroundMuted}
          />
        </Pressable>
      )}
      <Pressable
        ref={hint(`Việc treo: ${itemsLabel}`)}
        role="button"
        aria-label={`Xem việc treo của ${name}, ${itemsLabel}`}
        onPress={() => showItems(row)}
        // A fixed width keeps the actions of all rows in line.
        style={(state) => ({ ...action(state), width: narrow ? Math.max(48, TARGET) : 76 })}
      >
        <Icon name="ListTodo" size={15} color={waiting ? c.statusWarning : c.foregroundMuted} />
        {items > 0 && (
          <Text
            numberOfLines={1}
            style={{
              ...tail,
              fontWeight: waiting ? "700" : "600",
              fontVariant: ["tabular-nums"],
              color: waiting ? c.statusWarning : c.foregroundMuted,
            }}
          >
            {waiting || items}
            {waiting && !narrow ? " chờ" : ""}
          </Text>
        )}
      </Pressable>
      <Pressable
        ref={hint(blocked || "Nhắn")}
        role="button"
        aria-label={`Nhắn cho ${name}${blocked ? `. ${blocked}` : ""}`}
        aria-expanded={composing === key}
        onPress={() => compose(row)}
        style={(state) => ({
          ...action(state, composing === key),
          justifyContent: "center",
          opacity: blocked && composing !== key ? 0.4 : 1,
        })}
      >
        <Icon
          name="MessageSquare"
          size={15}
          color={composing === key ? c.foreground : c.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}
