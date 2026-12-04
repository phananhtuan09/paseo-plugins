import { devices, expect, test, type Page } from "@playwright/test";
import { addRoutine, botDirExists, byId, cliHome, createBot, deleteBot, observe, openBots, openRoutinesTab, quickPrompt, readBotState, runId } from "./helpers";

// Phone emulation of the web UI: an iPhone profile on Chromium (touch, mobile user agent, 390 px).
// It does not replace the native app; that is covered by NATIVE-MOBILE-CHECKLIST.md.
// The profile's own 664 px viewport height hides the lower model options, so use the project's compact
// viewport (390x844, see project-runtime.md) with the profile's touch and user agent.
test.use({ ...devices["iPhone 14"], viewport: { width: 390, height: 844 }, browserName: "chromium" });

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test("[MOB-01] bots, routine editor and a run work on a phone-sized touch screen", async ({ page }, info) => {
  const botName = `e2e-${runId}-mob`;
  const widths: Record<string, { list: boolean; editor: boolean }> = {};
  const consoleErrors: string[] = [];

  await openBots(page);
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  await createBot(page, botName);
  const backHidden = await byId(page, "back-to-bots").count();

  await openRoutinesTab(page);
  // A long-interval routine never fires by itself during the run; Run now starts the one agent turn.
  await addRoutine(page, { name: "Phone run", prompt: quickPrompt, schedule: { kind: "interval", minutes: 1440 } });
  await page.getByTestId("routine-run-Phone run").tap();
  const runRow = page.locator('[data-testid^="run-row-"]').first();
  await expect(runRow).toBeVisible({ timeout: 30_000 });
  const runStatus = page.locator('[data-testid^="run-status-"]').first();
  await expect(runStatus).toHaveText("Done", { timeout: 180_000 });

  const state = readBotState(cliHome, botName);
  const saveHeight = await byId(page, "routine-new").evaluate((el) => el.getBoundingClientRect().height);

  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await byId(page, "routine-new").tap();
    await expect(byId(page, "routine-save")).toBeVisible();
    const editor = await overflow(page);
    await page.getByRole("button", { name: "Cancel" }).locator("visible=true").tap();
    await expect(byId(page, "routine-save")).toHaveCount(0);
    widths[String(width)] = { list: await overflow(page), editor };
  }

  const observations = {
    actualPath: "iPhone 14 profile on Chromium -> Bots -> New bot -> Routines -> New routine -> tap Run now -> run history; overflow at 320/360/390",
    checks: [
      { id: "back_button_hidden_compact", source: "rendered DOM", expected: 0, actual: backHidden },
      { id: "run_done_in_ui", source: "run history badge", expected: "Done", actual: (await runStatus.innerText()).trim() },
      { id: "run_done_persisted", source: "runs.json", expected: "done", actual: state?.runs[0]?.status ?? null },
      { id: "no_overflow_320", source: "scrollWidth > clientWidth", expected: false, actual: widths["320"].list || widths["320"].editor },
      { id: "no_overflow_360", source: "scrollWidth > clientWidth", expected: false, actual: widths["360"].list || widths["360"].editor },
      { id: "no_overflow_390", source: "scrollWidth > clientWidth", expected: false, actual: widths["390"].list || widths["390"].editor },
      { id: "primary_button_height_ge_32", source: "getBoundingClientRect of New routine", expected: true, actual: saveHeight >= 32 },
      { id: "no_console_errors", source: "page console", expected: 0, actual: consoleErrors.length },
    ],
    measurements: { widths, newRoutineButtonHeight: saveHeight },
    cleanup: "INCOMPLETE",
  };
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await deleteBot(page, botName);
    observations.cleanup = state && !botDirExists(cliHome, state.botId) ? "COMPLETE" : "INCOMPLETE";
  } finally {
    await observe(info, observations);
  }
  for (const c of observations.checks) expect(c.actual, c.id).toEqual(c.expected);
  expect(observations.cleanup).toBe("COMPLETE");
});
