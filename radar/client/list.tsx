import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Branch, type BranchProps } from "./branch";
import { groups, type Group } from "./radar";
import type { Row } from "./rows";
import type { ProjectGroup } from "./scope";
import type { Node } from "./tree";
import { hoverOf, metaStyle, Spinner, TARGET } from "./ui";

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

export const stuckOf = (rows: readonly Row[]) => rows.filter((row) => row.signal.stuck).length;

export const summaryOf = (rows: readonly Row[]) =>
  (["need", "wait", "run"] as const).flatMap((group) => {
    const count = countOf(rows, group);
    return count ? [`${count} ${groupLabels[group].toLowerCase()}`] : [];
  });

export interface ListProps extends BranchProps {
  // Branches in list order, and the same branches by the project of their top session.
  forest: Node<Row>[];
  projects: ProjectGroup<Node<Row>>[];
  filtering: boolean;
  projectLabel: (group: ProjectGroup<unknown>) => string;
}

export function SessionList(props: ListProps) {
  const { theme, forest, tab, folds, filtering } = props;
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

  function capped(id: string, items: Node<Row>[], limit: number) {
    // Sessions that may be stuck are never cut either; they lead the running ones.
    const cap = Math.max(limit, items.findLastIndex((node) => node.signal.stuck) + 1);
    const long = items.length > cap + 1;
    const full = !!props.expanded[id];
    return (
      <>
        {(long && !full ? items.slice(0, cap) : items).map((node) => (
          <Branch key={node.row.agent.ref.key} {...props} node={node} />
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
      const items = forest.filter((node) => node.group === group);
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

  const membersOf = (group: ProjectGroup<Node<Row>>) => group.rows.flatMap((node) => node.members);
  return props.projects
    .map((group) => ({ group, members: membersOf(group) }))
    .sort(
      (a, b) =>
        countOf(b.members, "need") - countOf(a.members, "need") ||
        countOf(b.members, "wait") - countOf(a.members, "wait") ||
        Math.max(...b.members.map((row) => Date.parse(row.signal.at) || 0)) -
          Math.max(...a.members.map((row) => Date.parse(row.signal.at) || 0)),
    )
    .map(({ group, members }) => {
      const id = `project|${group.key}`;
      const need = countOf(members, "need");
      const stuck = stuckOf(members);
      const quiet = !need && !stuck && !countOf(members, "wait");
      // A filtered project always stays open.
      const folded = !filtering && (folds[id] ?? quiet);
      const parts = summaryOf(members).slice(0, stuck ? 1 : 2);
      if (stuck) parts.push(`${stuck} có thể kẹt`);
      if (!parts.length) parts.push(`${members.length} phiên`);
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
                      (need && !index) || (stuck && index === parts.length - 1)
                        ? { color: c.statusWarning, fontWeight: "600" }
                        : undefined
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
