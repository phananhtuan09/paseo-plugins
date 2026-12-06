import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BotScreen } from "./client/bot-screen";
import { BotsScreen } from "./client/bots-screen";
import { setPluginClient } from "./client/client-ref";
import { setOpenScreen } from "./client/nav";
import { BotsSidebarItem, OpenChatScreen } from "./client/sidebar";
import { startTaskEntries } from "./client/task-entries";
import { TaskRefsRow, TasksPanel, taskRefsSchema } from "./client/tasks-panel";

export default function contribute(client: PluginClientContext) {
  setOpenScreen(client.openScreen);
  setPluginClient(client);
  client.addScreen({ id: "bots", title: "Bots", Component: BotsScreen });
  client.addScreen({ id: "bot", title: "Bot settings", Component: BotScreen });
  client.addScreen({ id: "open-chat", title: "Opening chat", Component: OpenChatScreen });
  client.addSidebarHeaderItem({ id: "bots", title: "Bots", Component: BotsSidebarItem });
  client.addAgentPanel({ id: "tasks", title: "Tasks", icon: "ListChecks", locations: ["explorer"], Component: TasksPanel });
  client.addTimelineRenderer({ kind: "task-refs", version: 1, schema: taskRefsSchema, Component: TaskRefsRow });
  const stopTaskEntries = startTaskEntries(client);
  const stopNotificationOpen = client.onNotificationOpen(({ event, navigation }) => {
    const agentId = event.data?.agentId;
    if (typeof agentId === "string") navigation.openAgent({ agentId });
  });
  return () => {
    stopTaskEntries();
    stopNotificationOpen();
    setPluginClient(null);
    setOpenScreen(null);
  };
}
