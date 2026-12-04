import { useRpc } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import {
  routineDelete,
  routineList,
  routinePause,
  routineRunNow,
  routineSave,
  routineStopRun,
  runList,
  schedulePreview,
  type Routine,
  type Run,
  type RunStatus,
  type Schedule,
} from "../shared/contracts";
import {
  Badge,
  Banner,
  UiModal,
  Body,
  Button,
  Chip,
  ConfirmModal,
  Field,
  IconButton,
  Input,
  Muted,
  Row,
  Segmented,
  Skeleton,
  StatusDot,
  absoluteTime,
  errorMessage,
  relativeTime,
  useUi,
  type Tone,
} from "./ui";

const PRESETS = [
  { label: "Weekdays 09:00", expr: "0 9 * * 1-5" },
  { label: "Daily 09:00", expr: "0 9 * * *" },
  { label: "Hourly", expr: "0 * * * *" },
  { label: "Mondays 09:00", expr: "0 9 * * 1" },
];

const RUN_STATE: Record<RunStatus, { label: string; tone: Tone }> = {
  running: { label: "Running", tone: "accent" },
  waiting_permission: { label: "Waiting for approval", tone: "warning" },
  needs_answer: { label: "Needs answer", tone: "warning" },
  done: { label: "Done", tone: "success" },
  error: { label: "Failed", tone: "danger" },
  stopped: { label: "Stopped", tone: "muted" },
  skipped: { label: "Skipped", tone: "muted" },
};

const HISTORY_PAGE = 10;

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalText = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Builds the schedule from the form, or returns why the form is not a schedule yet. */
function buildSchedule(kind: Schedule["kind"], expr: string, timezone: string, minutes: string, at: string): Schedule | string {
  if (kind === "cron") return { kind, expr: expr.trim(), timezone: timezone.trim() };
  if (kind === "interval") {
    const n = Number(minutes);
    if (!/^\d+$/.test(minutes.trim()) || !Number.isInteger(n)) return "Enter a whole number of minutes";
    return { kind, minutes: n };
  }
  const when = new Date(at.trim().replace(" ", "T"));
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(at.trim()) || Number.isNaN(when.getTime())) return "Use the format YYYY-MM-DD HH:mm";
  return { kind, at: when.toISOString() };
}

function RoutineEditor({ botId, routine, onDone }: { botId: string; routine: Routine | null; onDone: () => void }) {
  const { theme } = useUi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const save = useRpc(routineSave);
  const preview = useRpc(schedulePreview);
  const existing = routine?.schedule;
  const [name, setName] = useState(routine?.name ?? "");
  const [prompt, setPrompt] = useState(routine?.prompt ?? "");
  const [kind, setKind] = useState<Schedule["kind"]>(existing?.kind ?? "cron");
  const [expr, setExpr] = useState(existing?.kind === "cron" ? existing.expr : "0 9 * * 1-5");
  const [timezone, setTimezone] = useState(existing?.kind === "cron" ? existing.timezone : localTimezone());
  const [minutes, setMinutes] = useState(existing?.kind === "interval" ? String(existing.minutes) : "60");
  const [at, setAt] = useState(
    existing?.kind === "once" ? toLocalText(new Date(existing.at)) : toLocalText(new Date(Date.now() + 10 * 60_000)),
  );

  const schedule = buildSchedule(kind, expr, timezone, minutes, at);
  const check = useQuery({
    queryKey: ["paseo-bot", "schedule-preview", schedule],
    queryFn: () => preview({ schedule: schedule as Schedule }),
    enabled: typeof schedule !== "string",
    placeholderData: (previous) => previous,
  });
  const scheduleError = typeof schedule === "string" ? schedule : (check.data?.error ?? null);

  const mutation = useMutation({
    mutationFn: () => {
      if (typeof schedule === "string") throw new Error(schedule);
      return save({ botId, routine: { id: routine?.id, name, prompt, schedule } });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["paseo-bot", "routines", botId] });
      toast.show(`Routine ${saved.name} saved`, { variant: "success" });
      onDone();
    },
  });
  const ready = name.trim().length > 0 && prompt.trim().length > 0 && !scheduleError && !check.isFetching;

  return (
    <UiModal title={routine ? `Edit ${routine.name}` : "New routine"} onClose={onDone}>
        <View style={{ gap: 4, marginHorizontal: -16 }}>
          <Field label="Name">
            <Input value={name} onChangeText={setName} placeholder="Morning briefing" testID="routine-name" label="Routine name" />
          </Field>
          <Field label="Prompt" hint="The first message of every run. Each run starts a new chat.">
            <Input value={prompt} onChangeText={setPrompt} multiline minHeight={100} placeholder="What should the bot do?" testID="routine-prompt" label="Routine prompt" />
          </Field>
          <Field label="Schedule" error={scheduleError}>
            <Segmented
              testIDPrefix="schedule"
              value={kind}
              onChange={setKind}
              options={[
                { value: "cron", label: "Cron" },
                { value: "interval", label: "Every N min" },
                { value: "once", label: "Once" },
              ]}
            />
            {kind === "cron" ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <Row wrap gap={6}>
                  {PRESETS.map((preset) => (
                    <Chip key={preset.expr} label={preset.label} selected={expr.trim() === preset.expr} onPress={() => setExpr(preset.expr)} testID={`preset-${preset.expr}`} />
                  ))}
                </Row>
                <Input value={expr} onChangeText={setExpr} placeholder="minute hour day month weekday" testID="routine-cron" label="Cron expression" mono invalid={Boolean(scheduleError)} />
                <Input value={timezone} onChangeText={setTimezone} placeholder="IANA time zone, e.g. Asia/Ho_Chi_Minh" testID="routine-timezone" label="Time zone" />
              </View>
            ) : null}
            {kind === "interval" ? (
              <View style={{ marginTop: 4 }}>
                <Input value={minutes} onChangeText={setMinutes} placeholder="5 to 1440" testID="routine-minutes" label="Minutes between runs" invalid={Boolean(scheduleError)} />
              </View>
            ) : null}
            {kind === "once" ? (
              <View style={{ marginTop: 4 }}>
                <Input value={at} onChangeText={setAt} placeholder="YYYY-MM-DD HH:mm (local time)" testID="routine-at" label="Run at (local time)" invalid={Boolean(scheduleError)} />
              </View>
            ) : null}
            {!scheduleError && check.data?.summary ? (
              <View testID="schedule-summary" style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: 4 }}>
                <Text style={{ color: theme.colors.statusSuccess, fontSize: 13 }}>✓</Text>
                <Text style={{ color: theme.colors.foreground, fontSize: 13, flex: 1 }}>
                  {check.data.summary}
                  {check.data.nextRunAt ? (
                    <Text style={{ color: theme.colors.foregroundMuted }}>
                      {" "}
                      · next {absoluteTime(check.data.nextRunAt)} ({relativeTime(check.data.nextRunAt)})
                    </Text>
                  ) : null}
                </Text>
              </View>
            ) : null}
          </Field>
        </View>
        {mutation.error ? <Banner tone="danger">{errorMessage(mutation.error)}</Banner> : null}
        <Row wrap>
          <Button label="Save routine" icon="Save" variant="primary" testID="routine-save" disabled={!ready} pending={mutation.isPending} onPress={() => mutation.mutate()} />
          <Button label="Cancel" variant="ghost" onPress={onDone} />
        </Row>
    </UiModal>
  );
}

function RoutineRow({
  routine,
  archived,
  onEdit,
  onDelete,
  onRunNow,
  onTogglePause,
  running,
  toggling,
}: {
  routine: Routine;
  archived: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRunNow: () => void;
  onTogglePause: () => void;
  running: boolean;
  toggling: boolean;
}) {
  const { theme, compact } = useUi();
  const next = routine.nextRunAt && !archived && !routine.paused ? routine.nextRunAt : null;
  const actions = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={`${routine.name} active`}
        accessibilityState={{ checked: !routine.paused, disabled: toggling }}
        testID={`routine-pause-${routine.name}`}
        disabled={toggling}
        onPress={onTogglePause}
        style={{ minHeight: 40, minWidth: 48, alignItems: "center", justifyContent: "center" }}
      >
        <View pointerEvents="none">
          <Switch
            value={!routine.paused}
            trackColor={{ true: theme.colors.accent, false: theme.colors.border }}
            thumbColor={theme.colors.accentForeground}
            {...{ activeThumbColor: theme.colors.accentForeground }}
          />
        </View>
      </Pressable>
      <IconButton icon="Play" label={`Run ${routine.name} now`} testID={`routine-run-${routine.name}`} disabled={archived} pending={running} onPress={onRunNow} />
      <IconButton icon="Pencil" label={`Edit ${routine.name}`} testID={`routine-edit-${routine.name}`} onPress={onEdit} />
      <IconButton icon="Trash2" tone="danger" label={`Delete ${routine.name}`} testID={`routine-delete-${routine.name}`} onPress={onDelete} />
    </View>
  );
  return (
    <View
      style={{ flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", gap: 4, paddingLeft: 16, paddingRight: 8, paddingVertical: 10 }}
      testID={`routine-row-${routine.name}`}
    >
      <View style={{ flex: compact ? undefined : 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Body bold lines={1}>
            {routine.name}
          </Body>
          {routine.paused ? <Badge label="Paused" tone="muted" icon="Pause" /> : null}
        </View>
        <Muted small lines={2}>
          {routine.summary}
        </Muted>
        <Muted small lines={2}>
          {next ? `Next ${relativeTime(next)} · ${absoluteTime(next)}` : archived ? "Bot archived" : "Not scheduled"}
          {` · Last ${relativeTime(routine.lastRunAt)}`}
        </Muted>
      </View>
      {compact ? <View style={{ alignSelf: "flex-end" }}>{actions}</View> : actions}
    </View>
  );
}

function RunRow({ run, onOpen, onStop, stopping }: { run: Run; onOpen?: () => void; onStop: () => void; stopping: boolean }) {
  const { theme } = useUi();
  const state = RUN_STATE[run.status];
  const attention = run.status === "needs_answer" || run.status === "waiting_permission";
  const active = run.status === "running" || run.status === "waiting_permission";
  return (
    <View
      testID={`run-row-${run.id}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingLeft: 14,
        paddingRight: 8,
        paddingVertical: 6,
        borderLeftWidth: 3,
        borderLeftColor: attention ? theme.colors.statusWarning : "transparent",
        backgroundColor: attention ? theme.colors.surface2 : "transparent",
      }}
    >
      <StatusDot tone={state.tone} busy={run.status === "running"} />
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${run.routineName} run`} disabled={!onOpen || !run.agentId} onPress={onOpen} style={{ flex: 1, minWidth: 0, minHeight: 40, justifyContent: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Body lines={1}>{run.routineName}</Body>
          <Badge label={state.label} tone={state.tone} testID={`run-status-${run.id}`} icon={run.status === "needs_answer" ? "MessageCircleQuestion" : undefined} />
        </View>
        <Muted small lines={1}>
          {relativeTime(run.startedAt)} · {absoluteTime(run.startedAt)}
          {run.note ? ` · ${run.note}` : ""}
        </Muted>
      </Pressable>
      {attention && run.agentId && onOpen ? (
        <Button label="Open chat" icon="MessageSquare" variant="primary" testID={`run-open-${run.id}`} onPress={onOpen} />
      ) : run.agentId && onOpen ? (
        <IconButton icon="MessageSquare" label="Open chat" testID={`run-open-${run.id}`} onPress={onOpen} />
      ) : null}
      {active ? <IconButton icon="CircleStop" tone="danger" label="Stop run" testID={`run-stop-${run.id}`} pending={stopping} onPress={onStop} /> : null}
    </View>
  );
}

export function BotRoutines({ botId, archived, onOpenAgent }: { botId: string; archived: boolean; onOpenAgent?: (agentId: string) => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const list = useRpc(routineList);
  const runs = useRpc(runList);
  const pause = useRpc(routinePause);
  const runNow = useRpc(routineRunNow);
  const stop = useRpc(routineStopRun);
  const del = useRpc(routineDelete);
  const routines = useQuery({ queryKey: ["paseo-bot", "routines", botId], queryFn: () => list({ botId }), refetchInterval: 5000 });
  const history = useQuery({ queryKey: ["paseo-bot", "runs", botId], queryFn: () => runs({ botId }), refetchInterval: 3000 });
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  const [deleting, setDeleting] = useState<Routine | null>(null);
  const [showAll, setShowAll] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["paseo-bot", "routines", botId] });
    void queryClient.invalidateQueries({ queryKey: ["paseo-bot", "runs", botId] });
    void queryClient.invalidateQueries({ queryKey: ["paseo-bot", "chats"] });
  };
  const togglePause = useMutation({ mutationFn: (r: Routine) => pause({ botId, routineId: r.id, paused: !r.paused }), onSuccess: refresh });
  const run = useMutation({
    mutationFn: (r: Routine) => runNow({ botId, routineId: r.id }),
    onSuccess: (result) => {
      refresh();
      if (result.status === "skipped") toast.show("Skipped: the previous run is still working", { variant: "warning" });
      else if (result.status === "error") toast.error(result.note ?? "Run failed");
      else toast.show(`${result.routineName} started`, { variant: "success" });
    },
  });
  const remove = useMutation({
    mutationFn: (r: Routine) => del({ botId, routineId: r.id }),
    onSuccess: (_result, r) => {
      setDeleting(null);
      refresh();
      toast.show(`Routine ${r.name} deleted`, { variant: "success" });
    },
  });
  const stopRun = useMutation({ mutationFn: (runId: string) => stop({ botId, runId }), onSuccess: refresh });

  const error = togglePause.error ?? run.error ?? stopRun.error;
  const allRuns = history.data?.runs ?? [];
  const shownRuns = showAll ? allRuns : allRuns.slice(0, HISTORY_PAGE);
  const items = routines.data?.routines ?? [];

  return (
    <View style={{ gap: 20 }}>
      {archived ? <Banner tone="warning">This bot is archived, so its routines are paused until you restore it.</Banner> : null}
      <SettingsSection
        title="Routines"
        info={<Muted small>Each run starts a new chat with the routine's prompt.</Muted>}
        trailing={<Button label="New routine" icon="Plus" variant="primary" testID="routine-new" onPress={() => setEditing("new")} />}
      >
        {error ? <Banner tone="danger">{errorMessage(error)}</Banner> : null}
        {routines.isLoading ? (
          <Skeleton rows={2} height={72} />
        ) : (
          <SettingsCard>
            {items.length === 0 ? (
              <View style={{ padding: 16 }}>
                <Muted>No routines yet. A routine runs a prompt on a schedule, for example a weekday morning briefing.</Muted>
              </View>
            ) : null}
            {items.map((routine, i) => (
              <View key={routine.id}>
                <RoutineRow
                  routine={routine}
                  archived={archived}
                  onEdit={() => setEditing(routine)}
                  onDelete={() => setDeleting(routine)}
                  onRunNow={() => run.mutate(routine)}
                  onTogglePause={() => togglePause.mutate(routine)}
                  running={run.isPending && run.variables?.id === routine.id}
                  toggling={togglePause.isPending && togglePause.variables?.id === routine.id}
                />
              </View>
            ))}
          </SettingsCard>
        )}
      </SettingsSection>

      <SettingsSection title="Run history">
        {history.isLoading ? (
          <Skeleton rows={3} height={48} />
        ) : (
          <SettingsCard>
            {allRuns.length === 0 ? (
              <View style={{ padding: 16 }}>
                <Muted>No runs yet.</Muted>
              </View>
            ) : null}
            {shownRuns.map((item, i) => (
              <View key={item.id}>
                <RunRow
                  run={item}
                  onOpen={item.agentId && onOpenAgent ? () => onOpenAgent(item.agentId as string) : undefined}
                  onStop={() => stopRun.mutate(item.id)}
                  stopping={stopRun.isPending && stopRun.variables === item.id}
                />
              </View>
            ))}
          </SettingsCard>
        )}
        {allRuns.length > HISTORY_PAGE ? (
          <View style={{ alignSelf: "flex-start" }}>
            <Button
              label={showAll ? "Show fewer" : `Show ${allRuns.length - HISTORY_PAGE} older runs`}
              icon={showAll ? "ChevronUp" : "ChevronDown"}
              variant="ghost"
              testID="runs-show-more"
              onPress={() => setShowAll(!showAll)}
            />
          </View>
        ) : null}
      </SettingsSection>

      {editing ? (
        <RoutineEditor key={editing === "new" ? "new" : editing.id} botId={botId} routine={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      ) : null}
      <ConfirmModal
        open={deleting !== null}
        title={`Delete routine ${deleting?.name ?? ""}?`}
        message="The routine stops running. Its past runs and chats are kept."
        confirmLabel="Delete routine"
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </View>
  );
}
