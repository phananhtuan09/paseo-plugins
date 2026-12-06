import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import {
  MEMORY_MAX_BYTES,
  MEMORY_MAX_LINES,
  type AvailableSkill,
  type Bot,
  type Routine,
  type Run,
  type Skill,
} from "../shared/contracts";
import { UsageError } from "./errors";
import { MEMORY_TEMPLATE } from "./protocol";

export interface StoredBot extends Bot {
  workspaceId: string | null;
}

export interface StoredRoutine extends Omit<Routine, "summary"> {
  createdAt: string;
}

export const ROOT = join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "paseo-bot");
const BOTS = join(ROOT, "bots");

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SKILL_MARKER = ".paseo-bot-managed";

/** Where each provider reads project skills, relative to the bot's working directory. */
const PROVIDER_SKILL_DIRS: Record<string, string> = {
  claude: ".claude/skills",
  codex: ".agents/skills",
  opencode: ".opencode/skills",
};

const FALLBACK_SKILL_DIR = ".paseo-bot/skills";

export const hasNativeSkills = (provider: string) => provider in PROVIDER_SKILL_DIRS;

/** Providers without skill support get their skills here and a list in the system prompt. */
export function skillDirFor(provider: string): string {
  return PROVIDER_SKILL_DIRS[provider] ?? FALLBACK_SKILL_DIR;
}

export function botDir(id: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new UsageError("Invalid bot id");
  return join(BOTS, id);
}
export const workDir = (id: string) => join(botDir(id), "workspace");

/** Returns the bot whose working directory is `cwd`, if any. */
export function botIdForCwd(cwd: string): string | null {
  const match = /^([a-zA-Z0-9-]+)[\\/]workspace[\\/]?$/.exec(relative(BOTS, cwd));
  return match && existsSync(join(BOTS, match[1], "bot.json")) ? match[1] : null;
}
const memoryPath = (id: string) => join(workDir(id), "MEMORY.md");

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    // Keep an unreadable file instead of letting the next write replace it with the fallback.
    const backup = `${path}.corrupt-${Date.now()}`;
    try {
      renameSync(path, backup);
    } catch {
      // The original stays in place if it cannot be moved.
    }
    console.error(`[paseo-bot] could not read ${path}; kept as ${backup}:`, error);
    return fallback;
  }
}

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}

// ---- bots

export function listBots(): StoredBot[] {
  if (!existsSync(BOTS)) return [];
  const bots: StoredBot[] = [];
  for (const entry of readdirSync(BOTS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bot = readJson<StoredBot | null>(join(BOTS, entry.name, "bot.json"), null);
    if (bot) bots.push(bot);
  }
  return bots.sort((a, b) => {
    if (a.id === "chief") return -1;
    if (b.id === "chief") return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function getBot(id: string): StoredBot {
  const bot = readJson<StoredBot | null>(join(botDir(id), "bot.json"), null);
  if (!bot) throw new UsageError(`Bot not found: ${id}`);
  return bot;
}

export function saveBot(bot: StoredBot): StoredBot {
  mkdirSync(botDir(bot.id), { recursive: true });
  writeJson(join(botDir(bot.id), "bot.json"), bot);
  return bot;
}

export function createBotRecord(
  input: Omit<Bot, "id" | "archivedAt" | "createdAt">,
  options: { id?: string; memory?: string } = {},
): StoredBot {
  const id = options.id ?? randomUUID();
  mkdirSync(workDir(id), { recursive: true });
  writeFileSync(memoryPath(id), options.memory ?? MEMORY_TEMPLATE);
  return saveBot({
    ...input,
    id,
    archivedAt: null,
    createdAt: new Date().toISOString(),
    workspaceId: null,
  });
}

export function deleteBotFiles(id: string): void {
  rmSync(botDir(id), { recursive: true, force: true });
}

export function publicBot(bot: StoredBot): Bot {
  const { workspaceId: _workspaceId, ...rest } = bot;
  return rest;
}

// ---- avatar

export function saveAvatar(id: string, pngBase64: string): void {
  const bytes = Buffer.from(pngBase64, "base64");
  if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) throw new Error("Invalid avatar image");
  writeFileSync(join(botDir(id), "avatar.png"), bytes);
}

export function readAvatar(id: string): string | null {
  const path = join(botDir(id), "avatar.png");
  if (!existsSync(path)) return null;
  return `data:image/png;base64,${readFileSync(path).toString("base64")}`;
}

// ---- memory

const hash = (text: string) => createHash("sha1").update(text).digest("hex");

export function readMemory(id: string) {
  mkdirSync(workDir(id), { recursive: true });
  if (!existsSync(memoryPath(id))) writeFileSync(memoryPath(id), MEMORY_TEMPLATE);
  const content = readFileSync(memoryPath(id), "utf8");
  const lines = content.split("\n").length;
  const bytes = Buffer.byteLength(content, "utf8");
  return {
    content,
    revision: hash(content),
    lines,
    bytes,
    overLimit: lines > MEMORY_MAX_LINES || bytes > MEMORY_MAX_BYTES,
    maxLines: MEMORY_MAX_LINES,
    maxBytes: MEMORY_MAX_BYTES,
  };
}

export function saveMemory(id: string, content: string, baseRevision: string) {
  const current = readMemory(id);
  if (current.revision !== baseRevision) {
    return { status: "conflict" as const, revision: current.revision };
  }
  writeFileSync(memoryPath(id), content);
  return { status: "saved" as const, revision: hash(content) };
}

// ---- service card

export const serviceCardPath = (id: string) => join(workDir(id), "memory", "service-card.md");

export function readServiceCard(id: string) {
  const path = serviceCardPath(id);
  if (!existsSync(path)) return { content: "", revision: hash(""), exists: false };
  const content = readFileSync(path, "utf8");
  return { content, revision: hash(content), exists: true };
}

export function saveServiceCard(id: string, content: string, baseRevision: string) {
  const current = readServiceCard(id);
  if (current.revision !== baseRevision) {
    return { status: "conflict" as const, revision: current.revision };
  }
  mkdirSync(join(workDir(id), "memory"), { recursive: true });
  writeFileSync(serviceCardPath(id), content);
  return { status: "saved" as const, revision: hash(content) };
}

// ---- skills

const skillsRoot = (id: string) => join(botDir(id), "skills");

function parseFrontmatter(text: string): { fields: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    if (/^[>|][+-]?$/.test(value)) {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) parts.push(lines[++i].trim());
      value = parts.join(" ");
    }
    fields[kv[1]] = value.replace(/^["']|["']$/g, "");
  }
  return { fields, body: match[2] };
}

function renderSkill(skill: Skill): string {
  const description = skill.description.replace(/\r?\n/g, " ").trim();
  return `---\nname: ${skill.name}\ndescription: ${JSON.stringify(description)}\n---\n\n${skill.body.trim()}\n`;
}

export function listSkills(id: string): Skill[] {
  const root = skillsRoot(id);
  if (!existsSync(root)) return [];
  const skills: Skill[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = join(root, entry.name, "SKILL.md");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const { fields, body } = parseFrontmatter(readFileSync(file, "utf8"));
    skills.push({ name: entry.name, description: fields.description ?? "", body: body.trim() });
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

export function saveSkill(id: string, skill: Skill, previousName: string | null): void {
  if (!SKILL_NAME.test(skill.name)) {
    throw new UsageError("Skill name must be lowercase letters, digits and hyphens");
  }
  if (!skill.description.trim()) throw new UsageError("Skill description is required");
  if (previousName && previousName !== skill.name) {
    if (!SKILL_NAME.test(previousName)) throw new UsageError("Invalid previous skill name");
    rmSync(join(skillsRoot(id), previousName), { recursive: true, force: true });
  }
  const dir = join(skillsRoot(id), skill.name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), renderSkill(skill));
  syncSkills(getBot(id));
}

export function deleteSkill(id: string, name: string): void {
  if (!SKILL_NAME.test(name)) throw new UsageError("Invalid skill name");
  rmSync(join(skillsRoot(id), name), { recursive: true, force: true });
  syncSkills(getBot(id));
}

const MACHINE_SKILL_ROOTS: Record<string, string> = {
  claude: join(homedir(), ".claude", "skills"),
  agents: join(homedir(), ".agents", "skills"),
};

export function availableSkills(): AvailableSkill[] {
  const out: AvailableSkill[] = [];
  const seen = new Set<string>();
  for (const [source, root] of Object.entries(MACHINE_SKILL_ROOTS)) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const file = join(root, entry.name, "SKILL.md");
      if (!SKILL_NAME.test(entry.name) || !existsSync(file) || seen.has(entry.name)) continue;
      seen.add(entry.name);
      const { fields } = parseFrontmatter(readFileSync(file, "utf8"));
      out.push({ name: entry.name, description: fields.description ?? "", source });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Copies a skill from the machine into the bot; the copy is independent of the original. */
export function importSkill(id: string, source: string, name: string): void {
  const root = MACHINE_SKILL_ROOTS[source];
  if (!root || !SKILL_NAME.test(name)) throw new Error("Unknown skill source");
  const from = join(root, name);
  if (!existsSync(join(from, "SKILL.md"))) throw new Error(`Skill not found: ${name}`);
  const to = join(skillsRoot(id), name);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(skillsRoot(id), { recursive: true });
  cpSync(from, to, { recursive: true, dereference: true });
  syncSkills(getBot(id));
}

/** Mirrors the bot's skills into the directory its provider reads, leaving foreign files alone. */
export function syncSkills(bot: StoredBot): void {
  const cwd = workDir(bot.id);
  mkdirSync(cwd, { recursive: true });
  const wanted = new Set(listSkills(bot.id).map((s) => s.name));
  for (const rel of [...Object.values(PROVIDER_SKILL_DIRS), FALLBACK_SKILL_DIR]) {
    const dir = join(cwd, rel);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const managed = existsSync(join(dir, entry.name, SKILL_MARKER));
      const keep = rel === skillDirFor(bot.provider) && wanted.has(entry.name);
      if (entry.isDirectory() && managed && !keep) {
        rmSync(join(dir, entry.name), { recursive: true, force: true });
      }
    }
  }
  const rel = skillDirFor(bot.provider);
  for (const name of wanted) {
    const target = join(cwd, rel, name);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(join(cwd, rel), { recursive: true });
    cpSync(join(skillsRoot(bot.id), name), target, { recursive: true });
    writeFileSync(join(target, SKILL_MARKER), "");
  }
}

// ---- routines and runs

const routinesFile = (id: string) => join(botDir(id), "routines.json");
const runsFile = (id: string) => join(botDir(id), "runs.json");

export const readRoutines = (id: string) => readJson<StoredRoutine[]>(routinesFile(id), []);
export const writeRoutines = (id: string, routines: StoredRoutine[]) =>
  writeJson(routinesFile(id), routines);
export const readRuns = (id: string) => readJson<Run[]>(runsFile(id), []);
/** Keeps the 200 newest finished runs; active runs are never dropped because reconciliation still tracks them. */
export function writeRuns(id: string, runs: Run[]): void {
  let finished = 0;
  const kept = runs.filter((run) => {
    if (run.status === "running" || run.status === "waiting_permission") return true;
    return finished++ < 200;
  });
  writeJson(runsFile(id), kept);
}
