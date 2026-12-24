import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { groups, type Group } from "./radar";
import { lookOf, previewOf, title, type Row } from "./rows";
import { groupByProject, type ProjectGroup } from "./scope";
import { Dot, hoverOf, metaStyle, relativeTime, Spinner, TARGET, type Theme } from "./ui";

const groupLabels: Record<Group, string> = {
  need: "Cần bạn",
  wait: "Chờ xem",
  run: "Đang chạy",
  rest: "Đang nghỉ",
};
// Sessions that need the user are never cut.
const caps: Record<Group, number> = { need: Infinity, wait: 6, run: 3, rest: 6 };
const PROJECT_CAP = 5;

export const countOf = (rows: readonly Row[], group: Group) =>
  rows.filter((row) => row.group === group).length;

export const summaryOf = (rows: readonly Row[]) =>
  (["need", "wait", "run"] as const).flatMap((group) => {
    const count = countOf(rows, group);
    return count ? [`${count} ${groupLabels[group].toLowerCase()}`] : [];
  });

export interface ListProps {
  theme: Theme;
  // Sorted with compareRows.
  rows: Row[];
  tab: "session" | "project";
  narrow: boolean;
  filtering: boolean;
  drafts: ReadonlySet<string>;
  folds: Record<string, boolean>;
  setFold: (key: string, folded: boolean) => void;
  expanded: Record<string, boolean>;
  setExpanded: (key: string, expanded: boolean) => void;
  projectLabel: (group: ProjectGroup<Row>) => string;
  open: (row: Row) => void;
  rowRef: (key: string, node: View | null) => void;
}

export function SessionList(props: ListProps) {
  const { theme, rows, tab, folds, filtering } = props;
  const c = theme.colors;

  function heading(
    id: string,
    label: string,
    folded: boolean,
    parts: { lead?: ReactNode; tail: ReactNode; spoken: string; fixed?: boolean },
  ) {
    return (
      <Pressable
        role="button"
        aria-expanded={!folded}
        aria-label={`${label}, ${parts.spoken}`}
        disabled={parts.fixed}
        onPress={() => props.setFold(id, !folded)}
        style={(state) => ({
          minHeight: Math.max(36, TARGET),
          marginTop: 4,
          paddingHorizontal: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          backgroundColor: hoverOf(state) && !parts.fixed ? c.surface1 : "transparent",
        })}
      >
        {parts.lead}
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, fontSize: 13, fontWeight: "700", color: c.foreground }}
        >
          {label}
        </Text>
        {parts.tail}
        {!parts.fixed && (
          <Icon
            name={folded ? "ChevronRight" : "ChevronDown"}
            size={14}
            color={c.foregroundMuted}
          />
        )}
      </Pressable>
    );
  }

  function capped(id: string, items: Row[], cap: number) {
    const long = items.length > cap + 1;
    const full = !!props.expanded[id];
    return (
      <>
        {(long && !full ? items.slice(0, cap) : items).map((row) => (
          <SessionRow key={row.agent.ref.key} row={row} {...props} />
        ))}
        {long && (
          <Pressable
            role="button"
            aria-expanded={full}
            onPress={() => props.setExpanded(id, !full)}
            style={(state) => ({
              minHeight: TARGET,
              justifyContent: "center",
              paddingLeft: 36,
              paddingRight: 12,
              backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
            })}
          >
            <Text style={{ fontSize: 13, fontWeight: "500", color: c.foregroundMuted }}>
              {full ? "Thu gọn" : `Xem thêm ${items.length - cap} phiên`}
            </Text>
          </Pressable>
        )}
      </>
    );
  }

  if (tab === "session")
    return groups.map((group) => {
      const items = rows.filter((row) => row.group === group);
      if (!items.length) return null;
      const id = `group|${group}`;
      const folded = folds[id] ?? group === "rest";
      return (
        <View key={id}>
          {heading(id, groupLabels[group], folded, {
            lead: group === "run" && <Spinner color={c.statusSuccess} />,
            tail: (
              <Text style={{ ...metaStyle(c), flex: 1, fontVariant: ["tabular-nums"] }}>
                {items.length}
              </Text>
            ),
            spoken: `${items.length} phiên`,
          })}
          {!folded && capped(id, items, caps[group])}
        </View>
      );
    });

  return groupByProject(rows)
    .sort(
      (a, b) =>
        countOf(b.rows, "need") - countOf(a.rows, "need") ||
        countOf(b.rows, "wait") - countOf(a.rows, "wait") ||
        Math.max(...b.rows.map((row) => Date.parse(row.signal.at) || 0)) -
          Math.max(...a.rows.map((row) => Date.parse(row.signal.at) || 0)),
    )
    .map((group) => {
      const id = `project|${group.key}`;
      const need = countOf(group.rows, "need");
      const quiet = !need && !countOf(group.rows, "wait");
      // A filtered project always stays open.
      const folded = !filtering && (folds[id] ?? quiet);
      const parts = summaryOf(group.rows).slice(0, 2);
      if (!parts.length) parts.push(`${group.rows.length} phiên`);
      return (
        <View key={id}>
          {heading(id, props.projectLabel(group), folded, {
            lead: <Icon name="FolderGit2" size={14} color={c.foregroundMuted} />,
            tail: (
              <Text
                numberOfLines={1}
                style={{
                  ...metaStyle(c),
                  flexGrow: 1,
                  flexShrink: 0,
                  textAlign: "right",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {parts.map((part, index) => (
                  <Text
                    key={part}
                    style={
                      need && !index ? { color: c.statusWarning, fontWeight: "600" } : undefined
                    }
                  >
                    {index ? " · " : ""}
                    {part}
                  </Text>
                ))}
              </Text>
            ),
            spoken: parts.join(", "),
            fixed: filtering,
          })}
          {!folded && capped(id, group.rows, PROJECT_CAP)}
        </View>
      );
    });
}

function SessionRow({ theme, row, tab, narrow, drafts, open, rowRef }: ListProps & { row: Row }) {
  const c = theme.colors;
  const meta = metaStyle(c);
  // The title gives way first; counts and times stay whole.
  const tail = { ...meta, flexShrink: 0 };
  const key = row.agent.ref.key;
  const look = lookOf(row);
  const byProject = tab === "project";
  const need = row.group === "need";
  const draft = drafts.has(key);
  const name = title(row);
  const time = relativeTime(row.signal.at);
  // These sessions sit in "Chờ xem" only because of their waiting items.
  const forItems =
    row.group === "wait" &&
    !row.warning &&
    !row.signal.finished &&
    (row.signal.state === "idle" || row.signal.state === "done");
  const showIcon = byProject || need || row.group === "wait" || row.agent.status === "closed";
  const end = byProject && !need
    ? row.group === "wait"
      ? groupLabels.wait
      : look.label
    : row.group === "run"
      ? ""
      : time;
  return (
    <Pressable
      ref={(node) => rowRef(key, node as View | null)}
      role="button"
      aria-label={[
        name,
        look.label,
        row.project,
        row.waiting ? `${row.waiting} việc chờ` : "",
        draft ? "có nháp chưa gửi" : "",
        row.changed ? "có cập nhật mới" : "",
        row.error,
        time,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={() => open(row)}
      style={(state) => ({
        minHeight: Math.max(34, TARGET),
        paddingHorizontal: 12,
        paddingVertical: 6,
        flexDirection: "row",
        gap: 8,
        backgroundColor: hoverOf(state) ? c.surface1 : "transparent",
      })}
    >
      <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>
        {showIcon &&
          (row.group === "run" ? (
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 5,
                borderWidth: 2,
                borderColor: c.statusSuccess,
              }}
            />
          ) : (
            <Icon name={forItems ? "ListTodo" : look.icon} size={15} color={c[look.tone]} />
          ))}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ minHeight: 20, flexDirection: "row", alignItems: "center", gap: 8 }}>
          {row.changed && <Dot color={c.statusSuccess} />}
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              flexGrow: byProject || need || narrow ? 1 : 0,
              fontSize: 14,
              lineHeight: 20,
              fontWeight: row.changed ? "700" : "500",
              color: c.foreground,
            }}
          >
            {name}
          </Text>
          {!byProject && !need && !narrow && (
            <View style={{ flexGrow: 1, flexShrink: 0 }}>
              <Text numberOfLines={1} style={{ ...meta, maxWidth: 88 }}>
                {row.project}
              </Text>
            </View>
          )}
          {!!row.error && <Icon name="CloudOff" size={13} color={c.statusWarning} />}
          {row.waiting > 0 && (
            <Text numberOfLines={1} style={{ ...tail, fontWeight: "700", color: c.statusWarning }}>
              {row.waiting} việc chờ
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
  );
}
