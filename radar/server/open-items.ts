import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { isBotSession } from "../shared/bots.ts";
import {
  AGENT_INSTRUCTIONS,
  OPEN_ITEMS_KEY,
  TOOL_NAME,
  applyAgentUpdate,
  formatForAgent,
  readStore,
  toJson,
  toolInputSchema,
} from "../shared/open-items.ts";

// Writes for one agent run one at a time, so two tool calls cannot drop each other's items.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, task: () => Promise<T>) {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  queues.set(key, next);
  void next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
  return next;
}

const openItemsTool = defineAgentTool({
  name: TOOL_NAME,
  title: "Radar open items",
  description:
    "Keep the user's list of unfinished work for this session: record items with `add`, close completed items with `done` (by id), or call with no arguments to list open items and their ids.",
  input: toolInputSchema,
  execute(input, { agent, paseo }) {
    return serial(agent.id, async () => {
      const handle = paseo.agents.ref(agent.id);
      // Read the latest metadata; the user may have closed items in the panel.
      await handle.refresh();
      const current = readStore(handle.current()?.metadata ?? agent.metadata);
      const writes = !!(input.add?.length || input.done?.length || input.scan);
      if (!writes) {
        return { text: current ? formatForAgent(current) : "No open items." };
      }
      const result = applyAgentUpdate(current, input, new Date().toISOString());
      await handle.setMetadata({ [OPEN_ITEMS_KEY]: toJson(result.store) } as never);
      const lines = [
        result.added.length
          ? `Recorded: ${result.added.map((item) => `${item.id} ${item.title}`).join("; ")}`
          : "",
        result.closed.length ? `Closed: ${result.closed.join(", ")}` : "",
        result.unknown.length ? `Unknown ids: ${result.unknown.join(", ")}` : "",
        result.skipped.length
          ? `Skipped (already listed, closed by the user, or list full): ${result.skipped.join("; ")}`
          : "",
        formatForAgent(result.store),
      ];
      return { text: lines.filter(Boolean).join("\n") };
    });
  },
});

export function registerOpenItems(server: PluginServerContext) {
  server.addHook("agent.open.before", async ({ request }) => {
    if (
      request.purpose !== "interactive" ||
      request.background ||
      !request.capabilities.tools ||
      request.capabilities.disabledTools.includes(TOOL_NAME) ||
      isBotSession({ labels: request.labels, cwd: request.cwd })
    )
      return;
    return {
      ...request,
      tools: [...request.tools, openItemsTool],
      ...(request.capabilities.appendSystemPrompt
        ? {
            appendSystemPrompt: [
              ...(request.appendSystemPrompt ?? []),
              AGENT_INSTRUCTIONS,
            ],
          }
        : {}),
    };
  });
}
