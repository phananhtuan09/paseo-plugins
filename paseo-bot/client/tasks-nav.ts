import type { PluginClientContext } from "@getpaseo/plugin/client";
import { focusTask } from "./tasks-focus";

const PANEL_ID = "tasks";

/** Opens the Tasks panel beside the Chief chat, or focuses it and retargets the task. */
export function openTasksPanel(
  client: Pick<PluginClientContext, "workspaceLayout" | "openPanel">,
  workspaceId: string,
  agentId: string,
  taskId?: string,
): void {
  if (!workspaceId) return;
  focusTask(agentId, taskId ?? null);
  const params: Record<string, string | number> = { agentId };
  try {
    const layout = client.workspaceLayout(workspaceId);
    layout.open({ panelId: PANEL_ID, params }, { placement: { type: "explorer" } });
  } catch {
    // Older apps open the panel in their Explorer through the previous API.
    try {
      client.openPanel(PANEL_ID, { workspaceId, agentId, location: "explorer" });
    } catch {
      // Nothing to open on this host.
    }
  }
}
