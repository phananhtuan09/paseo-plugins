import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { ChiefChat } from "../shared/contracts";
import { taskOverview } from "../shared/contracts";
import { openTasksPanel } from "./tasks-nav";

const POLL_MS = 4000;

interface Registration {
  agentId: string;
  workspaceId: string;
  header: ReturnType<PluginClientContext["addHeaderButton"]>;
  pill: ReturnType<PluginClientContext["addComposerPill"]>;
}

function pillLabel(chat: ChiefChat): string {
  const tasks = `${chat.total} task${chat.total === 1 ? "" : "s"}`;
  const active = `${chat.active} active`;
  return chat.needsAnswer > 0 ? `${tasks} · ${active} · ${chat.needsAnswer} needs answer` : `${tasks} · ${active}`;
}

/**
 * Registers the Tasks header button and composer pill for each Chief chat. Paseo's button
 * registrations are per agent, so they follow the Chief chats the daemon reports.
 */
export function startTaskEntries(client: PluginClientContext): () => void {
  const registrations = new Map<string, Registration>();
  let stopped = false;

  const remove = (agentId: string) => {
    const entry = registrations.get(agentId);
    if (!entry) return;
    entry.header.remove();
    entry.pill.remove();
    registrations.delete(agentId);
  };

  const sync = async () => {
    if (stopped) return;
    let chats: ChiefChat[];
    try {
      chats = (await client.rpc(taskOverview, {})).chats;
    } catch {
      return;
    }
    if (stopped) return;
    const seen = new Set<string>();
    for (const chat of chats) {
      if (!chat.workspaceId) continue;
      seen.add(chat.agentId);
      const existing = registrations.get(chat.agentId);
      if (existing && existing.workspaceId !== chat.workspaceId) remove(chat.agentId);
      const current = registrations.get(chat.agentId);
      if (!current) {
        const open = () => openTasksPanel(client, chat.workspaceId, chat.agentId);
        try {
          const header = client.addHeaderButton({
            id: "chief-tasks",
            workspaceId: chat.workspaceId,
            button: {
              title: "Tasks",
              icon: "ListChecks",
              label: chat.needsAnswer > 0 ? `Tasks · ${chat.needsAnswer}` : "Tasks",
              behavior: { kind: "action", onPress: open },
            },
          });
          const pill = client.addComposerPill({
            id: "chief-tasks",
            workspaceId: chat.workspaceId,
            agentId: chat.agentId,
            button: {
              title: "Open the tasks of this Chief chat",
              icon: "ListChecks",
              label: pillLabel(chat),
              visible: chat.total > 0,
              behavior: { kind: "action", onPress: open },
            },
          });
          registrations.set(chat.agentId, { agentId: chat.agentId, workspaceId: chat.workspaceId, header, pill });
        } catch {
          // The client does not know this workspace yet; the next poll retries.
        }
        continue;
      }
      current.header.update({ label: chat.needsAnswer > 0 ? `Tasks · ${chat.needsAnswer}` : "Tasks" });
      current.pill.update({ label: pillLabel(chat), visible: chat.total > 0 });
    }
    for (const agentId of [...registrations.keys()]) {
      if (!seen.has(agentId)) remove(agentId);
    }
  };

  void sync();
  const timer = setInterval(() => void sync(), POLL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
    for (const agentId of [...registrations.keys()]) remove(agentId);
  };
}
