import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { lookOf, previewOf, title, type Row } from "./rows";
import type { Node } from "./tree";
import { hoverOf, metaStyle, relativeTime, Spinner, TARGET, type Theme, tint } from "./ui";

const CHILD_CAP = 4;
// The status icon is 16 wide and centered here, so the lines meet it.
const ICON_Y = 16;
const LINE = 1.5;

export interface BranchProps {
  theme: Theme;
  tab: "session" | "project";
  narrow: boolean;
  drafts: ReadonlySet<string>;
  // Fold and "Xem thêm" states, keyed by place so the list and the detail stay apart.
  place: "list" | "detail";
  // The session on screen in the detail.
  current?: string;
  folds: Record<string, boolean>;
  setFold: (key: string, folded: boolean) => void;
  expanded: Record<string, boolean>;
  setExpanded: (key: string, expanded: boolean) => void;
  open: (row: Row) => void;
  rowRef?: (key: string, node: View | null) => void;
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
  const { theme, node, place } = props;
  const guides = props.guides ?? [];
  const c = theme.colors;
  const id = `${place}|${node.row.agent.ref.key}`;
  const folded = !!props.folds[id];
  const full = !!props.expanded[id];
  const { children } = node;
  // Sessions that need the user are never cut.
  const cap = Math.max(CHILD_CAP, children.filter((child) => child.group === "need").length);
  const long = children.length > cap + 1;
  // The session on screen stays visible in its own branch.
  const shown =
    long && !full
      ? children.filter(
          (child, index) =>
            index < cap || child.members.some((row) => row.agent.ref.key === props.current),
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
  place,
  current,
  open,
  rowRef,
  guides,
  folded,
  toggle,
}: BranchProps & { node: Node<Row>; guides: Guide[]; folded: boolean; toggle: () => void }) {
  const { row, parent, children } = node;
  const c = theme.colors;
  const meta = metaStyle(c);
  // The title gives way first; counts and times stay whole.
  const tail = { ...meta, flexShrink: 0 };
  const key = row.agent.ref.key;
  const look = lookOf(row);
  const detail = place === "detail";
  const byProject = tab === "project" && !detail;
  const need = row.group === "need";
  const draft = !detail && drafts.has(key);
  const fresh = !detail && row.changed;
  const name = title(row);
  const time = relativeTime(row.signal.at);
  // A folded branch still says how many hidden sessions need the user.
  const hidden = folded ? node.members.filter((item) => item !== row && item.group === "need").length : 0;
  const waiting = detail || hidden ? 0 : row.waiting;
  // A nested session names its project only when it differs from its parent's.
  const project =
    !narrow &&
    !hidden &&
    (parent ? parent.row.projectKey !== row.projectKey : !byProject && !need && !detail);
  // These sessions sit in "Chờ xem" only because of their waiting items.
  const forItems =
    row.group === "wait" &&
    !row.warning &&
    !row.signal.finished &&
    (row.signal.state === "idle" || row.signal.state === "done");
  // The icon already tells the status, so the words go first when space is short.
  const end =
    byProject && !need
      ? narrow && waiting > 0
        ? ""
        : (look.short ?? look.label)
      : row.group === "run"
        ? ""
        : time;
  return (
    <View
      style={{
        flexDirection: "row",
        paddingLeft: 12,
        paddingRight: children.length ? 4 : 12,
        backgroundColor:
          current === key ? (tint(c.accent, 0.28) ?? c.surface2) : "transparent",
      }}
    >
      <Guides theme={theme} narrow={narrow} guides={guides} dashed={node.via === "message"} />
      <Pressable
        ref={(view) => rowRef?.(key, view as View | null)}
        role="button"
        aria-current={current === key || undefined}
        aria-label={[
          name,
          look.label,
          parent
            ? `${node.via === "message" ? "nhận tin từ" : "phiên con của"} ${title(parent.row)}`
            : "",
          row.project,
          row.waiting ? `${row.waiting} việc chờ` : "",
          draft ? "có nháp chưa gửi" : "",
          fresh ? "có cập nhật mới" : "",
          row.error,
          time,
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={() => current !== key && open(row)}
        style={(state) => ({
          flex: 1,
          minWidth: 0,
          minHeight: Math.max(34, TARGET),
          paddingVertical: 6,
          flexDirection: "row",
          gap: 8,
          borderRadius: 6,
          backgroundColor: hoverOf(state) && current !== key ? c.surface1 : "transparent",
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
        <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>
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
                fontWeight: fresh ? "700" : detail ? "500" : "400",
                color: fresh || detail ? c.foreground : (tint(c.foreground, 0.75) ?? c.foreground),
              }}
            >
              {name}
            </Text>
            {node.via === "message" && !(narrow && waiting > 0) && (
              <Text numberOfLines={1} style={tail}>
                nhận tin
              </Text>
            )}
            {project && (
              <Text numberOfLines={1} style={{ ...tail, maxWidth: 88 }}>
                {row.project}
              </Text>
            )}
            <View style={{ flex: 1 }} />
            {!!row.error && <Icon name="CloudOff" size={13} color={c.statusWarning} />}
            {waiting > 0 && (
              <Text numberOfLines={1} style={{ ...tail, fontWeight: "700", color: c.statusWarning }}>
                {waiting} việc chờ
              </Text>
            )}
            {draft && <Text style={tail}>Nháp</Text>}
            {!!end && (
              <Text numberOfLines={1} style={tail}>
                {end}
              </Text>
            )}
          </View>
          {need && (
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
          aria-label={`${children.length} phiên con của ${name}${hidden ? `, ${hidden} cần bạn` : ""}`}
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
            {hidden ? `${hidden} cần bạn` : children.length}
          </Text>
          <Icon
            name={folded ? "ChevronRight" : "ChevronDown"}
            size={13}
            color={hidden ? c.statusWarning : c.foregroundMuted}
          />
        </Pressable>
      )}
    </View>
  );
}
