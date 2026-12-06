import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./store";

const LOG_DIR = join(ROOT, "logs");
export const BUG_REPORTS = join(ROOT, "bug-reports.md");
const KEEP_DAYS = 30;

export interface LogEntry {
  event: string;
  botId?: string | null;
  ok?: boolean;
  [key: string]: unknown;
}

let prunedDay = "";

function prune(today: string): void {
  if (prunedDay === today) return;
  prunedDay = today;
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const name of readdirSync(LOG_DIR)) {
    const day = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)?.[1];
    if (day && day < cutoff) rmSync(join(LOG_DIR, name), { force: true });
  }
}

/** Appends one audit line to logs/<day>.jsonl. Logging never throws. */
export function logEvent(entry: LogEntry): void {
  try {
    const at = new Date().toISOString();
    const day = at.slice(0, 10);
    mkdirSync(LOG_DIR, { recursive: true });
    prune(day);
    appendFileSync(join(LOG_DIR, `${day}.jsonl`), `${JSON.stringify({ at, ...entry })}\n`);
  } catch (error) {
    console.error("[paseo-bot] could not write the audit log", error);
  }
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Logs an unexpected error with its stack and returns the id that points to it. */
export function logError(entry: LogEntry, error: unknown): string {
  const errorId = `err_${randomBytes(4).toString("hex")}`;
  logEvent({
    ...entry,
    ok: false,
    errorId,
    error: errorMessage(error),
    stack: error instanceof Error ? error.stack : undefined,
  });
  console.error(`[paseo-bot] ${entry.event} failed (${errorId}):`, errorMessage(error));
  return errorId;
}

export interface BugReport {
  title: string;
  doing: string;
  steps: string;
  expected: string;
  actual: string;
  errorId?: string;
}

/** Appends a bot-written bug report to bug-reports.md and returns its id. */
export function appendBugReport(report: BugReport, source: { botId: string; botName: string; agentId: string }): string {
  const id = `bug_${randomBytes(4).toString("hex")}`;
  const at = new Date().toISOString();
  const section = [
    `## ${id}: ${report.title.trim()}`,
    "",
    `- Reported: ${at}`,
    `- Bot: ${source.botName} (${source.botId})`,
    `- Chat: ${source.agentId}`,
    `- Error id: ${report.errorId?.trim() || "none"}`,
    "",
    "### What the bot was doing",
    report.doing.trim(),
    "",
    "### Steps",
    report.steps.trim(),
    "",
    "### Expected",
    report.expected.trim(),
    "",
    "### Actual",
    report.actual.trim(),
    "",
    "",
  ].join("\n");
  mkdirSync(ROOT, { recursive: true });
  appendFileSync(BUG_REPORTS, section);
  logEvent({ event: "bug.report", botId: source.botId, ok: true, bugId: id, errorId: report.errorId ?? null, agentId: source.agentId });
  return id;
}
