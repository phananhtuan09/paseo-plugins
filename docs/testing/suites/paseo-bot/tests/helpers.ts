import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, type Page, type TestInfo } from "@playwright/test";

const run = promisify(execFile);

export const runId = process.env.RUNTIME_E2E_RUN_ID ?? `local${Date.now()}`;
export const cliHome = "/tmp/paseo-e2e-home";
export const noCliHome = "/tmp/paseo-e2e-nocli-home";
export const cliUrl = "http://127.0.0.1:6801";
export const noCliUrl = "http://127.0.0.1:6803";
export const quickPrompt = "Reply with the single word OK. Do not use tools.";

/** Runs the real `paseo` CLI against one isolated E2E daemon; never the default daemon. */
export async function paseo(home: string, args: string[]): Promise<string> {
  const { stdout } = await run("paseo", [...args, "--home", home], { maxBuffer: 16 * 1024 * 1024, timeout: 90_000 });
  return stdout;
}

export interface StoredRun {
  id: string;
  routineName: string;
  status: string;
  agentId?: string | null;
  note?: string | null;
}

/** Reads the plugin's persisted state under the E2E home, read-only. */
export function readBotState(home: string, botName: string): { botId: string; runs: StoredRun[] } | null {
  const root = join(home, "paseo-bot", "bots");
  if (!existsSync(root)) return null;
  for (const id of readdirSync(root)) {
    const file = join(root, id, "bot.json");
    if (!existsSync(file)) continue;
    if ((JSON.parse(readFileSync(file, "utf8")) as { name: string }).name !== botName) continue;
    const runsFile = join(root, id, "runs.json");
    const runs = existsSync(runsFile) ? (JSON.parse(readFileSync(runsFile, "utf8")) as StoredRun[]) : [];
    return { botId: id, runs };
  }
  return null;
}

export const botDirExists = (home: string, botId: string) => existsSync(join(home, "paseo-bot", "bots", botId));

/**
 * The Bots list and the bot settings stay mounted together, so a test id can match a hidden copy.
 * Always target the visible one.
 */
export const byId = (page: Page, id: string) => page.getByTestId(id).locator("visible=true");

/** The text input or textarea behind a test id; the id may sit on the input or on a wrapper. */
export const field = (page: Page, id: string) =>
  page
    .locator(`input[data-testid="${id}"], textarea[data-testid="${id}"], [data-testid="${id}"] input, [data-testid="${id}"] textarea`)
    .locator("visible=true")
    .first();

export async function openBots(page: Page): Promise<void> {
  await page.goto("/");
  const openMenu = page.getByRole("button", { name: "Open menu" });
  const entry = page.getByTestId("plugin-sidebar-paseo-bot-bots");
  // A fresh browser profile on a fresh E2E home shows two blocking dialogs: the plugin trust prompt
  // ("Allow plugin in this app?", asked once per browser context) and the "Welcome to Paseo" setup sheet.
  // Allowing is limited to paseo-bot on the isolated E2E daemon, which the human already approved.
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  const skipSetup = page.getByRole("button", { name: "Skip setup" });
  const blocker = allow.or(skipSetup).first();
  await expect(blocker.or(openMenu).or(entry).first()).toBeVisible({ timeout: 30_000 });
  // On a phone layout both sheets are stacked and the setup sheet covers the trust prompt, so try each
  // button briefly and go round again instead of waiting on a covered one.
  for (let i = 0; i < 8; i += 1) {
    await page.waitForTimeout(1_000);
    if (!(await allow.isVisible()) && !(await skipSetup.isVisible())) break;
    for (const button of [allow, skipSetup]) {
      if (await button.isVisible()) await button.click({ timeout: 2_000 }).catch(() => undefined);
    }
  }
  await expect(blocker).toHaveCount(0);
  await expect(openMenu.or(entry).first()).toBeVisible({ timeout: 30_000 });
  if (await openMenu.isVisible()) await openMenu.click();
  await entry.click({ timeout: 20_000 });
  await expect(byId(page, "new-bot").or(byId(page, "new-bot-empty")).first()).toBeVisible({ timeout: 20_000 });
}

/** Creates a bot through the form on a Haiku model in Auto mode and lands on its settings. */
export async function createBot(page: Page, name: string): Promise<void> {
  await byId(page, "new-bot").or(byId(page, "new-bot-empty")).first().click();
  await field(page, "bot-name").fill(name);
  await field(page, "bot-soul").fill("An E2E test bot. Answer in as few words as possible.");
  // New bots start on the provider's first model (Opus 5.5 on this host), so pick Haiku to keep turns cheap.
  await page.getByRole("button", { name: /^Model: / }).locator("visible=true").click();
  await page.getByRole("menuitem", { name: "Haiku 5.5", exact: true }).click();
  await expect(page.getByRole("button", { name: "Model: Haiku 5.5" }).locator("visible=true")).toBeVisible();
  await byId(page, "bot-save").click();
  await expect(page.getByRole("tab", { name: "Routines" }).locator("visible=true")).toBeVisible({ timeout: 20_000 });
}

export async function openRoutinesTab(page: Page): Promise<void> {
  await page.getByRole("tab", { name: "Routines" }).locator("visible=true").click();
  await expect(byId(page, "routine-new")).toBeVisible();
}

/** Local-time `YYYY-MM-DD HH:mm` for the "Once" schedule, `minutes` from now. */
export function onceAt(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export async function addRoutine(
  page: Page,
  routine: { name: string; prompt: string; schedule: { kind: "once"; at: string } | { kind: "interval"; minutes: number } },
): Promise<void> {
  await byId(page, "routine-new").click();
  await field(page, "routine-name").fill(routine.name);
  await field(page, "routine-prompt").fill(routine.prompt);
  if (routine.schedule.kind === "once") {
    await byId(page, "schedule-once").click();
    await field(page, "routine-at").fill(routine.schedule.at);
  } else {
    await byId(page, "schedule-interval").click();
    await field(page, "routine-minutes").fill(String(routine.schedule.minutes));
  }
  await expect(byId(page, "routine-save")).toBeEnabled();
  await byId(page, "routine-save").click();
  await expect(page.getByTestId(`routine-row-${routine.name}`)).toBeVisible({ timeout: 20_000 });
}

/** Archives and deletes a bot from its settings screen (delete is only offered after archive). */
export async function deleteBot(page: Page, name: string): Promise<void> {
  await openBots(page);
  await page.getByTestId(`settings-${name}`).click();
  // `bot-archive` and `bot-delete` are settings rows; the button to press is inside each row.
  await byId(page, "bot-archive").getByRole("button", { name: "Archive", exact: true }).click();
  const remove = byId(page, "bot-delete").getByRole("button", { name: "Delete", exact: true });
  await expect(remove).toBeEnabled({ timeout: 20_000 });
  await remove.click();
  await page.getByRole("button", { name: "Delete bot", exact: true }).click();
  await expect(page.getByTestId(`bot-row-${name}`)).toHaveCount(0, { timeout: 20_000 });
}

export async function observe(info: TestInfo, observations: Record<string, unknown>): Promise<void> {
  await info.attach("runtime-observations", { body: Buffer.from(JSON.stringify(observations)), contentType: "application/json" });
}

export async function poll<T>(read: () => T | null | undefined, timeoutMs: number, label: string): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 3_000));
  }
}
