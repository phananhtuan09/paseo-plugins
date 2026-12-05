import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BotScreen } from "./client/bot-screen";
import { BotsScreen } from "./client/bots-screen";
import { setOpenScreen } from "./client/nav";
import { BotsSidebarItem, OpenChatScreen } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  setOpenScreen(client.openScreen);
  client.addScreen({ id: "bots", title: "Bots", Component: BotsScreen });
  client.addScreen({ id: "bot", title: "Bot settings", Component: BotScreen });
  client.addScreen({ id: "open-chat", title: "Opening chat", Component: OpenChatScreen });
  client.addSidebarHeaderItem({ id: "bots", title: "Bots", Component: BotsSidebarItem });
  const stopNotificationOpen = client.onNotificationOpen(({ event, navigation }) => {
    const agentId = event.data?.agentId;
    if (typeof agentId === "string") navigation.openAgent({ agentId });
  });
  return () => {
    stopNotificationOpen();
    setOpenScreen(null);
  };
}
