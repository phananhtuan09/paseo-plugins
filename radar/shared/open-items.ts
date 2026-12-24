import { z } from "zod";

// Open items live in the agent's own metadata, so every client sees the same list
// and it outlives the bounded timeline window Radar reads.
export const OPEN_ITEMS_KEY = "radar.openItems";
export const TOOL_NAME = "radar_open_items";
// Marks Radar's own prompts so the panel can ignore them as session activity.
export const SCAN_MARK = "[Radar] Rà việc treo";

export const ITEM_KINDS = ["todo", "blocked", "verify", "propose", "ask"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MAX_TITLE = 300;
export const MAX_DETAIL = 4000;
const MAX_OPEN = 50;
const MAX_CLOSED = 30;

const itemSchema = z.object({
  id: z.string(),
  kind: z.enum(ITEM_KINDS),
  title: z.string(),
  detail: z.string().optional(),
  createdAt: z.string(),
  source: z.enum(["agent", "scan"]),
  givenAt: z.string().optional(),
  closedAt: z.string().optional(),
  closedBy: z.enum(["agent", "user"]).optional(),
});
const storeSchema = z.object({
  version: z.literal(1),
  nextId: z.number().int().nonnegative(),
  items: z.array(itemSchema),
  updatedAt: z.string(),
  scanRequestedAt: z.string().optional(),
  scanFinishedAt: z.string().optional(),
  scanAdded: z.number().int().optional(),
  scanClosed: z.number().int().optional(),
});
export type OpenItem = z.infer<typeof itemSchema>;
export type OpenItemsStore = z.infer<typeof storeSchema>;

export const addSchema = z.strictObject({
  kind: z
    .enum(ITEM_KINDS)
    .describe(
      "todo: not done yet; blocked: cannot continue (access, quota, failing dependency); verify: done but not verified; propose: follow-up you suggest; ask: a decision only the user can make",
    ),
  title: z
    .string()
    .min(1)
    .max(MAX_TITLE)
    .describe("One-line summary in the language you use with the user"),
  detail: z
    .string()
    .max(MAX_DETAIL)
    .optional()
    .describe("Context, cause, and how to proceed; Markdown allowed"),
});
export type ItemInput = z.infer<typeof addSchema>;

// Strict, so a call with unknown fields returns schema issues instead of silently listing.
export const toolInputSchema = z.strictObject({
  add: z.array(addSchema).max(20).optional().describe("Items to record"),
  done: z
    .array(z.string())
    .max(50)
    .optional()
    .describe("Ids of open items that are now completed"),
  scan: z
    .boolean()
    .optional()
    .describe("True only when answering Radar's request to review the whole session"),
});
export type ToolInput = z.infer<typeof toolInputSchema>;

export const AGENT_INSTRUCTIONS = [
  `This session has the \`${TOOL_NAME}\` tool, which keeps the user's list of unfinished work for this session in the Radar panel.`,
  "Before you end a turn that leaves something unfinished, record each thing with `add`: work you did not do, something blocked (missing access, quota, a failing dependency), something you did not verify, a follow-up you propose, or a decision only the user can make.",
  "Write `title` as a one-line summary and put the context, cause and how to proceed in `detail`, both in the language you use with the user.",
  "Do not record work you finish in the same turn, and do not record the same thing twice.",
  "When an open item is completed, close it with `done` and its id. Call the tool with no arguments to list open items and their ids.",
  "Do not mention the tool to the user unless asked.",
].join(" ");

export function readStore(metadata: unknown): OpenItemsStore | null {
  const value =
    metadata && typeof metadata === "object"
      ? (metadata as Record<string, unknown>)[OPEN_ITEMS_KEY]
      : undefined;
  const parsed = storeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function emptyStore(now: string): OpenItemsStore {
  return { version: 1, nextId: 1, items: [], updatedAt: now };
}

export const openItems = (store: OpenItemsStore | null) =>
  store?.items.filter((item) => !item.closedAt) ?? [];
export const closedItems = (store: OpenItemsStore | null) =>
  (store?.items.filter((item) => item.closedAt) ?? []).sort((a, b) =>
    (b.closedAt ?? "").localeCompare(a.closedAt ?? ""),
  );

// Items only the user can move forward and has not handed back to the agent yet.
export const waitsOnUser = (item: OpenItem) =>
  !item.givenAt && (item.kind === "ask" || item.kind === "blocked");

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

function prune(store: OpenItemsStore): OpenItemsStore {
  const closed = closedItems(store).slice(0, MAX_CLOSED);
  const keep = new Set([...openItems(store), ...closed]);
  return { ...store, items: store.items.filter((item) => keep.has(item)) };
}

export function applyAgentUpdate(
  current: OpenItemsStore | null,
  input: ToolInput,
  now: string,
) {
  let store = current ?? emptyStore(now);
  const added: OpenItem[] = [];
  const closed: string[] = [];
  const unknown: string[] = [];
  const skipped: string[] = [];
  const doneIds = new Set(input.done ?? []);
  const items = store.items.map((item) => {
    if (!doneIds.has(item.id)) return item;
    doneIds.delete(item.id);
    if (item.closedAt) return item;
    closed.push(item.id);
    return { ...item, closedAt: now, closedBy: "agent" as const };
  });
  unknown.push(...doneIds);
  let nextId = store.nextId;
  // An open item, or one the user closed, with the same title is not added again.
  const known = new Set(
    items
      .filter((item) => !item.closedAt || item.closedBy === "user")
      .map((item) => normalize(item.title)),
  );
  let open = items.filter((item) => !item.closedAt).length;
  for (const entry of input.add ?? []) {
    const key = normalize(entry.title);
    if (known.has(key) || open >= MAX_OPEN) {
      skipped.push(entry.title);
      continue;
    }
    known.add(key);
    open++;
    const item: OpenItem = {
      id: `i${nextId++}`,
      kind: entry.kind,
      title: entry.title.trim(),
      ...(entry.detail?.trim() ? { detail: entry.detail.trim() } : {}),
      createdAt: now,
      source: input.scan ? "scan" : "agent",
    };
    items.push(item);
    added.push(item);
  }
  store = { ...store, items, nextId, updatedAt: now };
  if (input.scan)
    store = {
      ...store,
      scanFinishedAt: now,
      scanAdded: added.length,
      scanClosed: closed.length,
    };
  return { store: prune(store), added, closed, unknown, skipped };
}

export function closeByUser(store: OpenItemsStore, ids: readonly string[], now: string) {
  const set = new Set(ids);
  return prune({
    ...store,
    updatedAt: now,
    items: store.items.map((item) =>
      set.has(item.id) && !item.closedAt
        ? { ...item, closedAt: now, closedBy: "user" as const }
        : item,
    ),
  });
}

export function markGiven(store: OpenItemsStore, ids: readonly string[], now: string) {
  const set = new Set(ids);
  return {
    ...store,
    updatedAt: now,
    items: store.items.map((item) =>
      set.has(item.id) && !item.closedAt ? { ...item, givenAt: now } : item,
    ),
  };
}

export function requestScan(store: OpenItemsStore | null, now: string): OpenItemsStore {
  const { scanFinishedAt, scanAdded, scanClosed, ...rest } = store ?? emptyStore(now);
  void scanFinishedAt;
  void scanAdded;
  void scanClosed;
  return { ...rest, scanRequestedAt: now, updatedAt: now };
}

export function cancelScan(store: OpenItemsStore, now: string): OpenItemsStore {
  const { scanRequestedAt, ...rest } = store;
  void scanRequestedAt;
  return { ...rest, updatedAt: now };
}

export function scanPending(store: OpenItemsStore | null) {
  return (
    !!store?.scanRequestedAt &&
    (!store.scanFinishedAt || store.scanFinishedAt < store.scanRequestedAt)
  );
}

export function scanPrompt(store: OpenItemsStore | null) {
  const closed = closedItems(store).filter((item) => item.closedBy === "user");
  return [
    `${SCAN_MARK}: hãy rà lại toàn bộ phiên này và ghi mọi việc còn dang dở bằng tool \`${TOOL_NAME}\` với \`scan: true\`.`,
    "Gồm việc chưa làm, việc bị chặn, việc chưa kiểm chứng, việc bạn đề xuất làm thêm và quyết định cần tôi chốt.",
    "Đóng (`done`) các việc trong danh sách đã xong. Gọi tool một lần kể cả khi không có gì mới, và chỉ trả lời ngắn sau đó.",
    ...(closed.length
      ? [
          "Bỏ qua các việc tôi đã đóng:",
          ...closed.slice(0, 15).map((item) => `- ${item.title}`),
        ]
      : []),
  ].join("\n");
}

export function giveLine(item: Pick<OpenItem, "title">) {
  return `- ${item.title}`;
}
export const GIVE_HEAD = "Làm tiếp các việc còn treo sau:";

export function formatForAgent(store: OpenItemsStore) {
  const open = openItems(store);
  if (!open.length) return "No open items.";
  return [
    "Open items:",
    ...open.map(
      (item) =>
        `- ${item.id} [${item.kind}] ${item.title}${item.givenAt ? " (the user asked you to do this)" : ""}`,
    ),
  ].join("\n");
}

// Metadata must be plain JSON; optional fields set to undefined are dropped.
export function toJson(store: OpenItemsStore) {
  return JSON.parse(JSON.stringify(store)) as Record<string, unknown>;
}
