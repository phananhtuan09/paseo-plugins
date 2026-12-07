import {
  type PluginAgentPanelProps,
  type PluginTimelineItemProps,
  useAgent,
  useRpc,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { z } from "zod";
import { taskArchive, taskOverview, type Task, type TaskStatus } from "../shared/contracts";
import { getPluginClient } from "./client-ref";
import { openTasksPanel } from "./tasks-nav";
import { focusTask, subscribeTaskFocus, taskFocusFor } from "./tasks-focus";
import {
  Badge,
  Body,
  ConfirmModal,
  IconButton,
  Muted,
  UiContext,
  absoluteTime,
  relativeTime,
  toneColor,
  useUi,
  type Tone,
} from "./ui";

export const taskRefsSchema = z.object({ ids: z.array(z.string()) });

const STATE: Record<TaskStatus, { label: string; icon: string; tone: Tone }> = {
  queued: { label: "Queued", icon: "Clock", tone: "muted" },
  working: { label: "Working", icon: "Loader", tone: "accent" },
  "input-required": { label: "Needs answer", icon: "MessageCircleQuestion", tone: "warning" },
  blocked: { label: "Blocked", icon: "CircleSlash", tone: "warning" },
  failed: { label: "Failed", icon: "CircleX", tone: "danger" },
  stalled: { label: "Stalled", icon: "CirclePause", tone: "danger" },
  completed: { label: "Completed", icon: "CircleCheck", tone: "success" },
  canceled: { label: "Canceled", icon: "Ban", tone: "muted" },
};

const GROUP: Record<TaskStatus, "attention" | "active" | "done"> = {
  queued: "active",
  working: "active",
  "input-required": "attention",
  blocked: "attention",
  failed: "attention",
  stalled: "attention",
  completed: "done",
  canceled: "done",
};

const RISK_LABEL = { low: "Low risk", medium: "Medium risk", high: "High risk" };

function TaskCard({
  task,
  expanded,
  focused,
  onToggle,
  onRef,
  onOpenChat,
  onDelete,
}: {
  task: Task;
  expanded: boolean;
  focused: boolean;
  onToggle: () => void;
  onRef: (y: number) => void;
  onOpenChat?: () => void;
  onDelete?: () => void;
}) {
  const { theme, compact } = useUi();
  const state = STATE[task.status];
  const color = toneColor(theme, state.tone);
  const verification = task.verification;
  const needsAnswer =
    task.needsUser ||
    task.status === "input-required" ||
    task.status === "blocked" ||
    task.status === "failed" ||
    task.status === "stalled";
  const verifyText =
    verification.state === "running"
      ? `Verifying · ${verification.tier}`
      : verification.state === "passed"
        ? `Verified · ${verification.tier}`
        : verification.state === "failed"
          ? `Verification failed · ${verification.tier}`
          : `Verification · ${verification.tier}`;

  return (
    <View
      testID={`task-${task.id}`}
      onLayout={(event) => onRef(event.nativeEvent.layout.y)}
      style={{
        borderWidth: focused ? 2 : 1,
        borderColor: focused ? theme.colors.foreground : color,
        backgroundColor: theme.colors.surface1,
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${task.id}, ${state.label}, ${task.botName}`}
        onPress={onToggle}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 10 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 }}>
          <Icon name={state.icon} size={14} color={color} />
          <Text style={{ color, fontSize: 12, fontWeight: "600" }}>{state.label}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>{task.id}</Text>
          <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
            {task.botName}
          </Text>
        </View>
        {compact ? null : <Muted small>{relativeTime(task.updatedAt)}</Muted>}
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
      </Pressable>
      <View style={{ paddingHorizontal: 10, paddingBottom: 10, gap: 6 }}>
        <Text numberOfLines={expanded ? undefined : 2} style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 18 }}>
          {task.objective}
        </Text>
        {needsAnswer && (task.question || task.note) ? (
          <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, padding: 8, backgroundColor: theme.colors.surface0 }}>
            <Muted small>
              {task.question ? "Asked · waiting for the owner" : `${task.botName} is blocked`}
            </Muted>
            <Text style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 18 }}>{task.question || task.note}</Text>
            {task.question ? <Muted small>Answer in the Chief chat; it replies to {task.botName}.</Muted> : null}
          </View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <Badge label={RISK_LABEL[task.risk]} tone="muted" />
          <Badge
            label={verifyText}
            tone={verification.state === "failed" ? "danger" : verification.state === "passed" ? "success" : verification.state === "running" ? "accent" : "muted"}
          />
          {task.reworkCount > 0 ? <Muted small>Reworked {task.reworkCount}×</Muted> : null}
          <View style={{ flex: 1 }} />
          {onDelete ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete task ${task.id}`} onPress={onDelete} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 }}>
              <Icon name="Trash2" size={12} color={theme.colors.foregroundMuted} />
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Delete</Text>
            </Pressable>
          ) : null}
          {onOpenChat ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${task.botName} chat`} onPress={onOpenChat} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 }}>
              <Icon name="ExternalLink" size={12} color={theme.colors.foregroundMuted} />
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Open {task.botName} chat</Text>
            </Pressable>
          ) : null}
        </View>
        {expanded ? (
          <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8, gap: 8 }}>
            {task.report ? (
              <View style={{ gap: 4 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>Report from {task.botName}</Text>
                <Text style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 18 }}>{task.report.summary}</Text>
                {task.report.criteria.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    {task.report.criteria.map((entry, index) => (
                      <View key={`${entry.criterion}-${index}`} style={{ flexDirection: "row", gap: 6 }}>
                        <Icon name={entry.passed ? "CircleCheck" : "CircleX"} size={14} color={entry.passed ? theme.colors.statusSuccess : theme.colors.statusDanger} />
                        <View style={{ flex: 1, gap: 1 }}>
                          <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>{entry.criterion}</Text>
                          <Text selectable style={{ color: theme.colors.foregroundMuted, fontFamily: "monospace", fontSize: 11 }}>
                            {entry.evidence}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
                {task.report.artifacts.length > 0 ? <Detail label="Files" value={task.report.artifacts.join(", ")} mono /> : null}
                {task.report.serviceCard ? <Detail label="Service card" value={task.report.serviceCard} mono /> : null}
                {task.report.notVerified ? <Detail label="Not verified" value={task.report.notVerified} /> : null}
              </View>
            ) : (
              <Muted small>No report yet.</Muted>
            )}
            {task.signals && task.signals.warnings.length > 0 ? (
              <Detail label="Signals" value={task.signals.warnings.join("; ")} danger />
            ) : task.signals ? (
              <Muted small>Plugin signals are clean.</Muted>
            ) : null}
            {verification.evidence.length > 0 ? <Detail label="Verification" value={verification.evidence.join("; ")} mono /> : null}
            {task.dependsOn.length > 0 ? <Detail label="Depends on" value={task.dependsOn.join(", ")} /> : null}
            <View style={{ gap: 2 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>History</Text>
              {task.history.slice(-6).map((entry, index) => (
                <Text key={`${entry.at}-${index}`} style={{ color: theme.colors.foregroundMuted, fontSize: 11, lineHeight: 15 }}>
                  {absoluteTime(entry.at)} · {entry.to}
                  {entry.note ? ` · ${entry.note}` : ""}
                </Text>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Detail({ label, value, mono, danger }: { label: string; value: string; mono?: boolean; danger?: boolean }) {
  const { theme } = useUi();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, width: 72 }}>{label}</Text>
      <Text
        selectable
        style={{
          flex: 1,
          color: danger ? theme.colors.statusDanger : theme.colors.foreground,
          fontFamily: mono ? "monospace" : undefined,
          fontSize: 11,
          lineHeight: 15,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

export function TasksPanel(props: PluginAgentPanelProps) {
  const { theme, layout, workspaceId, params, tab, navigation } = props;
  const ui = useMemo(() => ({ theme, compact: layout.compact }), [theme, layout.compact]);
  const read = useRpc(taskOverview);
  const archive = useRpc(taskArchive);
  const overview = useQuery({ queryKey: ["paseo-bot", "tasks"], queryFn: () => read({}), refetchInterval: 3000 });
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (taskId: string) => archive({ taskId }),
    onSuccess: (result) => {
      if (result.failedChats.length === 0) setDeleting(null);
      void overview.refetch();
    },
  });
  const agentId = params.agentId;
  const focusState = useSyncExternalStore(
    subscribeTaskFocus,
    () => taskFocusFor(agentId),
    () => undefined,
  );
  const taskId = focusState?.taskId ?? null;
  const focus = focusState?.token ?? 0;
  const [open, setOpen] = useState<Record<string, boolean>>(() => (taskId ? { [taskId]: true } : {}));
  const positions = useRef<Record<string, number>>({});
  const scroller = useRef<NativeScrollView | null>(null);

  const isChiefChat = overview.data?.chats.some((chat) => chat.agentId === agentId) ?? false;
  const tasks = (overview.data?.tasks ?? []).filter((task) => task.chiefAgentId === agentId);

  useEffect(() => {
    if (taskId) setOpen((previous) => ({ ...previous, [taskId]: true }));
  }, [taskId, focus]);

  useEffect(() => {
    if (!taskId || focus === 0) return;
    const timer = setTimeout(() => {
      const y = positions.current[taskId];
      if (typeof y === "number") scroller.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [taskId, focus, tasks.length]);

  const groups = useMemo(
    () => ({
      attention: tasks.filter((task) => GROUP[task.status] === "attention"),
      active: tasks.filter((task) => GROUP[task.status] === "active"),
      done: tasks.filter((task) => GROUP[task.status] === "done"),
    }),
    [tasks],
  );

  const close = () => {
    const client = getPluginClient();
    try {
      const editor = client?.workspaceLayout(workspaceId);
      if (editor) {
        editor.close(tab.id);
        return;
      }
    } catch {
      // The app has no layout handle.
    }
    try {
      client?.workspaceLayout(workspaceId).explorer.hide();
      return;
    } catch {
      // The panel is a regular pane on this app; switch back to the chat.
    }
    navigation?.openAgent({ agentId });
  };

  const renderGroup = (label: string, entries: Task[]) => (
    <View style={{ gap: 8 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600", marginTop: 4 }}>{label}</Text>
      {entries.length > 0 ? (
        entries.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            expanded={open[task.id] ?? false}
            focused={task.id === taskId}
            onToggle={() => setOpen((previous) => ({ ...previous, [task.id]: !(previous[task.id] ?? false) }))}
            onRef={(y) => {
              positions.current[task.id] = y;
            }}
            onOpenChat={task.workerAgentId && navigation ? () => navigation.openAgent({ agentId: task.workerAgentId as string }) : undefined}
            onDelete={task.status === "completed" || task.status === "canceled" ? () => setDeleting(task.id) : undefined}
          />
        ))
      ) : (
        <Muted small>No tasks.</Muted>
      )}
    </View>
  );

  return (
    <UiContext.Provider value={ui}>
      <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
          <Icon name="ListChecks" size={16} color={theme.colors.foregroundMuted} />
          <Body bold>Tasks</Body>
          <Muted small>this chat</Muted>
          <View style={{ flex: 1 }} />
          <IconButton icon="X" label="Close tasks" onPress={close} testID="tasks-close" />
        </View>
        {overview.error ? <Muted small>Could not load tasks.</Muted> : null}
        <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
          {!isChiefChat && tasks.length === 0 ? (
            <Muted>Tasks are tracked in Chief's chat. Open a task with Chief to see it here.</Muted>
          ) : null}
          {overview.isLoading && tasks.length === 0 ? <Muted>Loading tasks…</Muted> : null}
          {isChiefChat && tasks.length === 0 && !overview.isLoading ? <Muted>No tasks in this chat yet. Ask Chief to get something done.</Muted> : null}
          {renderGroup("Needs attention", groups.attention)}
          {renderGroup("Active", groups.active)}
          {renderGroup("Done", groups.done)}
        </ScrollView>
        <ConfirmModal
          open={deleting !== null}
          title={`Delete task ${deleting ?? ""}?`}
          message="The task disappears from this panel and from Chief's task list, and its worker, verify and review chats are archived."
          confirmLabel="Delete task"
          pending={remove.isPending}
          error={
            remove.error ??
            (remove.data && remove.data.failedChats.length > 0
              ? new Error(`The task was deleted, but ${remove.data.failedChats.length} of its chats could not be archived.`)
              : undefined)
          }
          onConfirm={() => deleting && remove.mutate(deleting)}
          onClose={() => {
            setDeleting(null);
            remove.reset();
          }}
        />
      </View>
    </UiContext.Provider>
  );
}

/** Clickable task ids under a Chief reply, added by the daemon after a turn. */
export function TaskRefsRow({ theme, layout, agentId, item }: PluginTimelineItemProps<z.infer<typeof taskRefsSchema>>) {
  const ui = useMemo(() => ({ theme, compact: layout.compact }), [theme, layout.compact]);
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const ids = item.data.ids;
  if (ids.length === 0) return null;
  return (
    <UiContext.Provider value={ui}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingVertical: 2 }}>
        <Muted small>Tasks in this reply:</Muted>
        {ids.map((id) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={`Open task ${id}`}
            onPress={() => {
              if (!workspaceId) return;
              const client = getPluginClient();
              if (!client) return;
              openTasksPanel(client, workspaceId, agentId, id);
            }}
            style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}
          >
            <Text style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>{id}</Text>
          </Pressable>
        ))}
      </View>
    </UiContext.Provider>
  );
}
