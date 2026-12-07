import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { RpcOutput } from "@getpaseo/plugin";
import type { providerAccounts } from "../shared/accounts";

type Env = Record<string, string | undefined>;
type ProviderEntry = { extends?: string; enabled?: boolean; env?: Record<string, string> };

const FAMILIES = ["claude", "codex"] as const;
type Family = (typeof FAMILIES)[number];

async function readJson(path: string): Promise<any> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

// Claude Code keeps its account profile in $CLAUDE_CONFIG_DIR/.claude.json, or ~/.claude.json by default.
async function claudeEmail(env: Env, home: string) {
  const dir = env.CLAUDE_CONFIG_DIR;
  const state = await readJson(dir ? join(dir, ".claude.json") : join(home, ".claude.json"));
  return typeof state?.oauthAccount?.emailAddress === "string" ? state.oauthAccount.emailAddress : null;
}

// Codex keeps its ChatGPT login in $CODEX_HOME/auth.json; the email is a claim of the id token.
async function codexEmail(env: Env, home: string) {
  const auth = await readJson(join(env.CODEX_HOME || join(home, ".codex"), "auth.json"));
  const payload = auth?.tokens?.id_token?.split(".")[1];
  if (!payload) return null;
  try {
    const email = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).email;
    return typeof email === "string" ? email : null;
  } catch {
    return null;
  }
}

export async function readProviderAccounts(): Promise<RpcOutput<typeof providerAccounts>> {
  const paseoHome = process.env.PASEO_HOME || join(homedir(), ".paseo");
  const config = await readJson(join(paseoHome, "config.json"));
  const configured: Record<string, ProviderEntry> = config?.agents?.providers ?? {};
  const providers: Record<string, ProviderEntry> = { claude: {}, codex: {}, ...configured };

  const accounts: RpcOutput<typeof providerAccounts>["accounts"] = {};
  for (const [id, entry] of Object.entries(providers)) {
    const family = (entry.extends ?? id) as Family;
    if (!FAMILIES.includes(family) || entry.enabled === false) continue;
    // Providers inherit the daemon environment, with their configured env layered on top.
    const env: Env = { ...process.env, ...entry.env };
    const home = env.HOME || homedir();
    accounts[id] = { family, email: family === "claude" ? await claudeEmail(env, home) : await codexEmail(env, home) };
  }
  return { accounts };
}
