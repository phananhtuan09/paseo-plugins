import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { BotScreen } from "./client/bot-screen";
import { BotsScreen } from "./client/bots-screen";
import { setOpenScreen } from "./client/nav";

function BotsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Bot"
      label="Bots"
      active={currentScreen?.screenId === "bots" || currentScreen?.screenId === "bot"}
      onPress={() => openScreen({ screenId: "bots" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  setOpenScreen(client.openScreen);
  client.addScreen({ id: "bots", title: "Bots", Component: BotsScreen });
  client.addScreen({ id: "bot", title: "Bot settings", Component: BotScreen });
  client.addSidebarHeaderItem({ id: "bots", title: "Bots", Component: BotsItem });
  return () => setOpenScreen(null);
}
