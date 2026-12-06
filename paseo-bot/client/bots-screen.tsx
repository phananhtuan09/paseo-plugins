import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  CHIEF_ID,
  botArchive,
  botList,
  botPin,
  botRestore,
  chatArchive,
  chatCreate,
  chatList,
  taskOverview,
  type Bot,
  type Chat,
} from "../shared/contracts";
import { BotAvatar } from "./avatar";
import { ChiefAvatar } from "./chief";
import { openBotScreen } from "./nav";
import { providerIssue, useProviders } from "./providers";
import {
  Badge,
  Banner,
  Body,
  Button,
  IconButton,
  Muted,
  Segmented,
  Skeleton,
  StatusDot,
  Title,
  UiContext,
  errorMessage,
  relativeTime,
  useUi,
  type Tone,
} from "./ui";

export function chatState(chat: Chat): { label: string; tone: Tone; busy?: boolean } {
  if (chat.waitingPermission) return { label: "Waiting for approval", tone: "warning" };
  if (chat.status === "running" || chat.status === "initializing") return { label: "Running", tone: "accent", busy: true };
  if (chat.status === "error") return { label: "Failed", tone: "danger" };
  if (chat.needsAnswer) return { label: "Needs answer", tone: "warning" };
  return { label: "Done", tone: "success" };
}

function ThreadRow({ chat, onOpen, onArchive, archiving }: { chat: Chat; onOpen?: () => void; onArchive: () => void; archiving: boolean }) {
  const { theme, compact } = useUi();
  const state = chatState(chat);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open chat ${chat.title}, ${state.label}`}
        testID={`open-chat-${chat.agentId}`}
        disabled={!onOpen}
        onPress={onOpen}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flex: 1,
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 10,
          borderRadius: 8,
          backgroundColor: pressed || hovered ? theme.colors.surface2 : "transparent",
        })}
      >
        <StatusDot tone={state.tone} busy={state.busy} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Body lines={1}>{chat.title}</Body>
          <Text numberOfLines={1} style={{ fontSize: 12, color: state.tone === "warning" || state.tone === "danger" ? theme.colors[state.tone === "warning" ? "statusWarning" : "statusDanger"] : theme.colors.foregroundMuted }}>
            {state.label} · {relativeTime(chat.updatedAt)}
          </Text>
        </View>
        {chat.routineRunId ? compact ? <Icon name="Clock" size={14} color={theme.colors.foregroundMuted} /> : <Badge label="Routine" tone="muted" icon="Clock" /> : null}
      </Pressable>
      <IconButton icon="Archive" label={`Archive chat ${chat.title}`} onPress={onArchive} pending={archiving} testID={`archive-chat-${chat.agentId}`} />
    </View>
  );
}

function ChiefRow({
  bot,
  chats,
  active,
  attention,
  expanded,
  onToggle,
  onOpenAgent,
}: {
  bot: Bot;
  chats: Chat[];
  active: number;
  attention: number;
  expanded: boolean;
  onToggle: () => void;
  onOpenAgent?: (agentId: string) => void;
}) {
  const { theme, compact } = useUi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const providers = useProviders();
  const createChat = useRpc(chatCreate);
  const archiveChat = useRpc(chatArchive);
  const pinBot = useRpc(botPin);
  const issue = providerIssue(providers.data, bot.provider);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["paseo-bot"] });

  const newChat = useMutation({
    mutationFn: () => createChat({ botId: bot.id }),
    onSuccess: ({ agentId }) => {
      void refresh();
      onOpenAgent?.(agentId);
    },
  });
  const pinMutation = useMutation({
    mutationFn: () => pinBot({ botId: bot.id, pinned: !bot.pinned }),
    onSuccess: () => void refresh(),
  });
  const archiveChatMutation = useMutation({
    mutationFn: (agentId: string) => archiveChat({ agentId }),
    onSuccess: () => void refresh(),
  });
  const error = newChat.error ?? archiveChatMutation.error ?? pinMutation.error;

  return (
    <View
      testID="chief-row"
      style={{
        backgroundColor: theme.colors.surface2,
        borderColor: theme.colors.accent,
        borderWidth: 1.5,
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`Chief. ${active} active tasks. ${expanded ? "Hide" : "Show"} chats`}
          testID="toggle-chief"
          onPress={onToggle}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            padding: 14,
            backgroundColor: hovered ? theme.colors.surface1 : "transparent",
          })}
        >
          <ChiefAvatar size={compact ? 36 : 40} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Body bold>Chief</Body>
              <Badge label="Lead" tone="accent" icon="Crown" solid testID="chief-badge" />
              {attention > 0 ? (
                <Badge label={`${attention} need${attention === 1 ? "s" : ""} attention`} tone="warning" icon="BellDot" testID="chief-attention" />
              ) : null}
              {active > 0 ? <Badge label={`${active} active`} tone="accent" testID="chief-active" /> : null}
            </View>
            <Muted small lines={2}>
              Runs your other bots · {active} active task{active === 1 ? "" : "s"}
              {chats.length > 0 ? ` · ${chats.length} chat${chats.length === 1 ? "" : "s"}` : " · no chats yet"}
            </Muted>
            {chats[0] ? <Muted small lines={1}>{chats[0].title} · {relativeTime(chats[0].updatedAt)}</Muted> : null}
          </View>
          {compact ? null : <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={16} color={theme.colors.foregroundMuted} />}
        </Pressable>
        {compact ? (
          <IconButton icon="MessageSquarePlus" label="New chat with Chief" tone="accent" disabled={Boolean(issue)} pending={newChat.isPending} onPress={() => newChat.mutate()} testID="new-chat-chief" />
        ) : (
          <Button label="New chat" icon="Plus" variant="primary" disabled={Boolean(issue)} pending={newChat.isPending} onPress={() => newChat.mutate()} testID="new-chat-chief" />
        )}
        <IconButton
          icon="Pin"
          label={bot.pinned ? "Unpin Chief from the sidebar" : "Pin Chief to the sidebar"}
          tone={bot.pinned ? "accent" : undefined}
          pending={pinMutation.isPending}
          onPress={() => pinMutation.mutate()}
          testID="pin-chief"
        />
        <IconButton icon="Settings" label="Chief settings" onPress={() => openBotScreen(bot.id)} testID="settings-chief" />
      </View>
      {issue ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
          <Banner tone="warning">{issue} New chat is disabled until the provider is available.</Banner>
        </View>
      ) : null}
      {error ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
          <Banner tone="danger">{errorMessage(error)}</Banner>
        </View>
      ) : null}
      {expanded ? (
        <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.border, padding: 6, gap: 2 }}>
          {chats.length === 0 ? (
            <View style={{ padding: 10 }}>
              <Muted>No chats yet. Start one with New chat.</Muted>
            </View>
          ) : null}
          {chats.map((chat) => (
            <ThreadRow
              key={chat.agentId}
              chat={chat}
              onOpen={onOpenAgent ? () => onOpenAgent(chat.agentId) : undefined}
              onArchive={() => archiveChatMutation.mutate(chat.agentId)}
              archiving={archiveChatMutation.isPending && archiveChatMutation.variables === chat.agentId}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function BotRow({
  bot,
  chats,
  expanded,
  onToggle,
  onOpenAgent,
}: {
  bot: Bot;
  chats: Chat[];
  expanded: boolean;
  onToggle: () => void;
  onOpenAgent?: (agentId: string) => void;
}) {
  const { theme, compact } = useUi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const providers = useProviders();
  const createChat = useRpc(chatCreate);
  const archiveChat = useRpc(chatArchive);
  const archiveBot = useRpc(botArchive);
  const restoreBot = useRpc(botRestore);
  const pinBot = useRpc(botPin);
  const issue = providerIssue(providers.data, bot.provider);
  const archived = Boolean(bot.archivedAt);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["paseo-bot"] });

  const newChat = useMutation({
    mutationFn: () => createChat({ botId: bot.id }),
    onSuccess: ({ agentId }) => {
      void refresh();
      onOpenAgent?.(agentId);
    },
  });
  const archiveMutation = useMutation({
    mutationFn: () => (archived ? restoreBot({ botId: bot.id }) : archiveBot({ botId: bot.id })),
    onSuccess: () => {
      void refresh();
      toast.show(archived ? `${bot.name} restored` : `${bot.name} archived. Its routines are paused.`, { variant: "success" });
    },
  });
  const pinMutation = useMutation({
    mutationFn: () => pinBot({ botId: bot.id, pinned: !bot.pinned }),
    onSuccess: () => void refresh(),
  });
  const archiveChatMutation = useMutation({
    mutationFn: (agentId: string) => archiveChat({ agentId }),
    onSuccess: () => void refresh(),
  });

  const running = chats.filter((c) => chatState(c).busy).length;
  const attention = chats.filter((c) => chatState(c).tone === "warning").length;
  const lastActivity = chats[0]?.updatedAt ?? null;
  const error = newChat.error ?? archiveMutation.error ?? archiveChatMutation.error ?? pinMutation.error;

  return (
    <View
      testID={`bot-row-${bot.name}`}
      style={{ backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 12, overflow: "hidden" }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${bot.name}, ${chats.length} chats. ${expanded ? "Hide" : "Show"} threads`}
          testID={`toggle-${bot.name}`}
          onPress={onToggle}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            padding: 12,
            backgroundColor: hovered ? theme.colors.surface2 : "transparent",
          })}
        >
          <BotAvatar botId={bot.id} avatar={bot.avatar} size={compact ? 36 : 40} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Body bold lines={1}>
                {bot.name}
              </Body>
              {running > 0 ? <Badge label={`${running} running`} tone="accent" testID={`badge-running-${bot.name}`} /> : null}
              {attention > 0 ? <Badge label={`${attention} need${attention === 1 ? "s" : ""} attention`} tone="warning" icon="BellDot" testID={`badge-attention-${bot.name}`} /> : null}
            </View>
            {compact ? (
              <>
                <Muted small lines={1}>
                  {bot.model || bot.provider}
                </Muted>
                <Muted small lines={1}>
                  {lastActivity ? `Active ${relativeTime(lastActivity)}` : "No chats yet"}
                </Muted>
              </>
            ) : (
              <Muted small lines={1}>
                {bot.model || bot.provider} · {lastActivity ? `active ${relativeTime(lastActivity)}` : "no chats yet"}
              </Muted>
            )}
          </View>
          {compact ? null : <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={16} color={theme.colors.foregroundMuted} />}
        </Pressable>
        {!archived ? (
          compact ? (
            <IconButton icon="MessageSquarePlus" label={`New chat with ${bot.name}`} tone="accent" disabled={Boolean(issue)} pending={newChat.isPending} onPress={() => newChat.mutate()} testID={`new-chat-${bot.name}`} />
          ) : (
            <Button label="New chat" icon="Plus" variant="primary" disabled={Boolean(issue)} pending={newChat.isPending} onPress={() => newChat.mutate()} testID={`new-chat-${bot.name}`} />
          )
        ) : null}
        {!archived ? (
          <IconButton
            icon="Pin"
            label={bot.pinned ? `Unpin ${bot.name} from the sidebar` : `Pin ${bot.name} to the sidebar`}
            tone={bot.pinned ? "accent" : undefined}
            pending={pinMutation.isPending}
            onPress={() => pinMutation.mutate()}
            testID={`pin-${bot.name}`}
          />
        ) : null}
        <IconButton icon="Settings" label={`${bot.name} settings`} onPress={() => openBotScreen(bot.id)} testID={`settings-${bot.name}`} />
        <IconButton
          icon={archived ? "ArchiveRestore" : "Archive"}
          label={archived ? `Restore ${bot.name}` : `Archive ${bot.name}`}
          pending={archiveMutation.isPending}
          onPress={() => archiveMutation.mutate()}
          testID={`archive-${bot.name}`}
        />
      </View>
      {issue && !archived ? (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          <Banner tone="warning">{issue} New chat is disabled until the provider is available.</Banner>
        </View>
      ) : null}
      {error ? (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          <Banner tone="danger">{errorMessage(error)}</Banner>
        </View>
      ) : null}
      {expanded ? (
        <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.border, padding: 6, gap: 2 }}>
          {chats.length === 0 ? (
            <View style={{ padding: 10 }}>
              <Muted>No chats yet.{archived ? "" : " Start one with New chat."}</Muted>
            </View>
          ) : null}
          {chats.map((chat) => (
            <ThreadRow
              key={chat.agentId}
              chat={chat}
              onOpen={onOpenAgent ? () => onOpenAgent(chat.agentId) : undefined}
              onArchive={() => archiveChatMutation.mutate(chat.agentId)}
              archiving={archiveChatMutation.isPending && archiveChatMutation.variables === chat.agentId}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function BotsScreen({ theme, layout, navigation }: PluginScreenProps) {
  const ui = useMemo(() => ({ theme, compact: layout.compact }), [theme, layout.compact]);
  const listBots = useRpc(botList);
  const listChats = useRpc(chatList);
  const readTasks = useRpc(taskOverview);
  const [filter, setFilter] = useState<"active" | "archived">("active");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const bots = useQuery({ queryKey: ["paseo-bot", "bots"], queryFn: () => listBots({}), refetchInterval: 5000 });
  const chats = useQuery({ queryKey: ["paseo-bot", "chats"], queryFn: () => listChats({}), refetchInterval: 4000 });
  const tasks = useQuery({ queryKey: ["paseo-bot", "tasks"], queryFn: () => readTasks({}), refetchInterval: 4000 });

  const all = bots.data?.bots ?? [];
  const visible = all.filter((b) => (filter === "archived") === Boolean(b.archivedAt));
  const archivedCount = all.filter((b) => b.archivedAt).length;
  const chief = all.find((b) => b.id === CHIEF_ID) ?? null;
  const chiefTasks = tasks.data?.tasks ?? [];
  const chiefActive = chiefTasks.filter((task) => task.status === "queued" || task.status === "working").length;
  const chiefAttention = chiefTasks.filter(
    (task) =>
      task.status === "input-required" || task.status === "blocked" || task.status === "failed" || task.status === "stalled",
  ).length;
  const chiefChats = (chats.data?.chats ?? []).filter((chat) => chat.botId === CHIEF_ID);

  return (
    <UiContext.Provider value={ui}>
      <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 16, maxWidth: 880, width: "100%", alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Title>Bots</Title>
            <Muted small>Personal assistants with their own memory, skills and routines.</Muted>
          </View>
          <Button label="New bot" icon="Plus" variant="primary" testID="new-bot" onPress={() => openBotScreen("new")} />
        </View>
        {all.length > 0 ? (
          <Segmented
            testIDPrefix="filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: archivedCount > 0 ? `Archived (${archivedCount})` : "Archived" },
            ]}
          />
        ) : null}
        {bots.error ? <Banner tone="danger">{errorMessage(bots.error)}</Banner> : null}
        {bots.isLoading ? <Skeleton rows={3} height={64} /> : null}
        {!bots.isLoading && all.length === 0 ? (
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 48, paddingHorizontal: 16, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, borderRadius: 12 }}>
            <Icon name="Bot" size={32} color={theme.colors.foregroundMuted} />
            <Body bold>No bots yet</Body>
            <View style={{ maxWidth: 420 }}>
              <Muted>
                A bot is an assistant with a name, a role, its own memory file, skills and scheduled routines. Every chat with it runs as a normal Paseo agent.
              </Muted>
            </View>
            <Button label="New bot" icon="Plus" variant="primary" testID="new-bot-empty" onPress={() => openBotScreen("new")} />
          </View>
        ) : null}
        {!bots.isLoading && all.length > 0 && visible.length === 0 && !chief ? (
          <Muted>{filter === "active" ? "All bots are archived." : "No archived bots."}</Muted>
        ) : null}
        {filter === "active" && chief ? (
          <ChiefRow
            bot={chief}
            chats={chiefChats}
            active={chiefActive}
            attention={chiefAttention}
            expanded={expanded[chief.id] ?? false}
            onToggle={() => setExpanded((prev) => ({ ...prev, [chief.id]: !(prev[chief.id] ?? false) }))}
            onOpenAgent={navigation ? (agentId) => navigation.openAgent({ agentId }) : undefined}
          />
        ) : null}
        {visible
          .filter((bot) => bot.id !== CHIEF_ID)
          .map((bot) => (
            <BotRow
              key={bot.id}
              bot={bot}
              chats={(chats.data?.chats ?? []).filter((c) => c.botId === bot.id)}
              expanded={expanded[bot.id] ?? false}
              onToggle={() => setExpanded((prev) => ({ ...prev, [bot.id]: !(prev[bot.id] ?? false) }))}
              onOpenAgent={navigation ? (agentId) => navigation.openAgent({ agentId }) : undefined}
            />
          ))}
      </ScrollView>
    </UiContext.Provider>
  );
}
