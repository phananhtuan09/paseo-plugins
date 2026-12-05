import { type PluginIconProps, type PluginScreenProps, type PluginSidebarItemProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useState, type ComponentType } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { botList, chatList, type Bot, type Chat } from "../shared/contracts";
import { BotAvatar } from "./avatar";
import { UiContext, toneColor, type Tone } from "./ui";

const RECENT_CHATS = 5;
/** Sidebar rows have no nesting, so icons carry the indent: bots under "Bots", chats under their bot. */
const BOT_INDENT = 14;
const CHAT_INDENT = 28;

type Status = "running" | "approval" | "answer" | "failed" | "done";

function chatStatus(chat: Chat): Status {
  if (chat.waitingPermission) return "approval";
  if (chat.status === "running" || chat.status === "initializing") return "running";
  if (chat.status === "error") return "failed";
  if (chat.needsAnswer) return "answer";
  return "done";
}

/** The most urgent status among a bot's chats, or null when nothing needs a look. */
function botStatus(chats: Chat[]): Status | null {
  const statuses = new Set(chats.map(chatStatus));
  for (const status of ["approval", "answer", "failed", "running"] as const) {
    if (statuses.has(status)) return status;
  }
  return null;
}

const STATUS_ICON: Record<Exclude<Status, "running">, { icon: string; tone: Tone }> = {
  approval: { icon: "ShieldAlert", tone: "warning" },
  answer: { icon: "MessageCircleQuestion", tone: "warning" },
  failed: { icon: "CircleX", tone: "danger" },
  done: { icon: "CircleCheck", tone: "muted" },
};

/** Icon components receive size and color only, so the theme comes in through a closure. */
function statusIcon(theme: PluginSidebarItemProps["theme"], status: Status, indent: number): ComponentType<PluginIconProps> {
  return function StatusGlyph({ size }: PluginIconProps) {
    const tone: Tone = status === "running" ? "accent" : STATUS_ICON[status].tone;
    const color = toneColor(theme, tone);
    return (
      <View style={{ paddingLeft: indent, width: size + indent, height: size, alignItems: "center", justifyContent: "center" }}>
        {status === "running" ? (
          <ActivityIndicator size="small" color={color} style={{ transform: [{ scale: 0.7 }] }} />
        ) : (
          <Icon name={STATUS_ICON[status].icon} size={size} color={color} />
        )}
      </View>
    );
  };
}

const STATUS_LABEL: Record<Status, string> = {
  running: "running",
  approval: "waiting for approval",
  answer: "needs an answer",
  failed: "failed",
  done: "done",
};

function chatTitle(bot: Bot, chat: Chat): string {
  const prefix = `${bot.name} · `;
  return chat.title.startsWith(prefix) ? chat.title.slice(prefix.length) : chat.title;
}

/** The sidebar item remounts when the sidebar re-renders; keep what the user opened. */
const remembered: { expanded: Record<string, boolean>; groupOpen: boolean } = { expanded: {}, groupOpen: true };

const overallIcons = new WeakMap<object, Partial<Record<Status, ComponentType<PluginIconProps>>>>();
function overallIcon(theme: PluginSidebarItemProps["theme"], status: Status): ComponentType<PluginIconProps> {
  let byStatus = overallIcons.get(theme);
  if (!byStatus) overallIcons.set(theme, (byStatus = {}));
  return (byStatus[status] ??= statusIcon(theme, status, 0));
}

export function BotsSidebarItem({ theme, layout, currentScreen, openScreen }: PluginSidebarItemProps) {
  const ui = useMemo(() => ({ theme, compact: layout.compact }), [theme, layout.compact]);
  const listBots = useRpc(botList);
  const listChats = useRpc(chatList);
  const bots = useQuery({ queryKey: ["paseo-bot", "bots"], queryFn: () => listBots({}), refetchInterval: 5000 });
  const chats = useQuery({ queryKey: ["paseo-bot", "chats"], queryFn: () => listChats({}), refetchInterval: 4000 });
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => remembered.expanded);
  const [groupOpen, setGroupOpen] = useState(() => remembered.groupOpen);
  useEffect(() => {
    remembered.expanded = expanded;
    remembered.groupOpen = groupOpen;
  }, [expanded, groupOpen]);

  const active = (bots.data?.bots ?? []).filter((b) => !b.archivedAt);
  const pinned = active.filter((b) => b.pinned);
  const others = active.length - pinned.length;
  const allChats = chats.data?.chats ?? [];
  const activeIds = new Set(active.map((b) => b.id));
  const overall = botStatus(allChats.filter((c) => activeIds.has(c.botId)));
  const OverallStatus = overall ? overallIcon(theme, overall) : null;
  const openChat = (agentId: string) => openScreen({ screenId: "open-chat", params: { agentId } });

  // Icon components are recreated per render; keep them stable per status so rows do not remount.
  const icons = useMemo(() => {
    const make = (indent: number) =>
      Object.fromEntries(
        (["running", "approval", "answer", "failed", "done"] as const).map((s) => [s, statusIcon(theme, s, indent)]),
      ) as Record<Status, ComponentType<PluginIconProps>>;
    return { bot: make(0), chat: make(CHAT_INDENT) };
  }, [theme]);
  const avatars = useMemo(() => new Map<string, ComponentType<PluginIconProps>>(), [theme]);
  const avatarIcon = (bot: Bot) => {
    const key = `${bot.id}:${JSON.stringify(bot.avatar)}`;
    let icon = avatars.get(key);
    if (!icon) {
      icon = function Avatar({ size }: PluginIconProps) {
        return (
          <UiContext.Provider value={ui}>
            <View style={{ paddingLeft: BOT_INDENT, width: size + BOT_INDENT, height: size }}>
              <BotAvatar botId={bot.id} avatar={bot.avatar} size={size} />
            </View>
          </UiContext.Provider>
        );
      };
      avatars.set(key, icon);
    }
    return icon;
  };

  return (
    <>
      <SidebarRow
        icon="Bot"
        label="Bots"
        active={currentScreen?.screenId === "bots" || currentScreen?.screenId === "bot"}
        onPress={() => openScreen({ screenId: "bots" })}
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 4 }}>
            {OverallStatus ? (
              <View accessible accessibilityLabel={`A bot ${STATUS_LABEL[overall as Status]}`}>
                <OverallStatus size={14} color="" />
              </View>
            ) : null}
            {pinned.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={groupOpen ? "Hide pinned bots" : "Show pinned bots"}
                accessibilityState={{ expanded: groupOpen }}
                hitSlop={8}
                onPress={() => setGroupOpen((open) => !open)}
                style={{ padding: 2 }}
              >
                <Icon name={groupOpen ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        }
      />
      {groupOpen
        ? pinned.map((bot) => {
            const botChats = allChats.filter((c) => c.botId === bot.id);
            const status = botStatus(botChats);
            const open = expanded[bot.id] ?? false;
            const recent = botChats.slice(0, RECENT_CHATS);
            const BotStatus = status ? icons.bot[status] : null;
            return (
              <Fragment key={bot.id}>
                <SidebarRow
                  id={`bot-${bot.id}`}
                  icon={avatarIcon(bot)}
                  label={bot.name}
                  onPress={() => setExpanded((prev) => ({ ...prev, [bot.id]: !open }))}
                  trailing={
                    <View
                      accessible
                      accessibilityLabel={`${bot.name}: ${status ? STATUS_LABEL[status] : "idle"}, ${open ? "expanded" : "collapsed"}`}
                      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 4 }}
                    >
                      {BotStatus ? <BotStatus size={14} color="" /> : null}
                      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
                    </View>
                  }
                />
                {open
                  ? recent.length > 0
                    ? recent.map((chat) => (
                        <SidebarRow
                          key={chat.agentId}
                          id={`chat-${chat.agentId}`}
                          icon={icons.chat[chatStatus(chat)]}
                          label={chatTitle(bot, chat)}
                          onPress={() => openChat(chat.agentId)}
                        />
                      ))
                    : (
                        <SidebarRow id={`empty-${bot.id}`} icon={icons.chat.done} label="No chats yet" onPress={() => openScreen({ screenId: "bots" })} />
                      )
                  : null}
              </Fragment>
            );
          })
        : null}
      {groupOpen && pinned.length > 0 && others > 0 ? (
        <SidebarRow
          id="more"
          icon={moreIcon}
          label={`${others} more bot${others === 1 ? "" : "s"}`}
          onPress={() => openScreen({ screenId: "bots" })}
        />
      ) : null}
    </>
  );
}

function moreIcon({ size, color }: PluginIconProps) {
  return (
    <View style={{ paddingLeft: BOT_INDENT, width: size + BOT_INDENT, height: size }}>
      <Icon name="Ellipsis" size={size} color={color} />
    </View>
  );
}

/** Sidebar items cannot navigate to an agent, so they open this screen, which hands off at once. */
export function OpenChatScreen({ params, navigation, theme }: PluginScreenProps) {
  const agentId = typeof params.agentId === "string" ? params.agentId : null;
  useEffect(() => {
    if (agentId && navigation) navigation.openAgent({ agentId });
  }, [agentId, navigation]);
  return <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }} />;
}
