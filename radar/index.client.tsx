import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Radar } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addWorkspacePanel({
    id: "radar",
    title: "Radar",
    icon: "Radar",
    locations: ["explorer"],
    minWidth: 320,
    Component: Radar,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-radar",
    title: "Open Radar",
    icon: "Radar",
    context: "workspace",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open({ panelId: "radar" }, { placement: { type: "explorer" } });
    },
  });

  return () => {
    removeCommand();
    removePanel();
  };
}
