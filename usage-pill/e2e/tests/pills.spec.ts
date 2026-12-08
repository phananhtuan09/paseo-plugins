import { expect, test, type Page } from "@playwright/test";

// Requires a Claude fixture agent and an OpenCode Go fixture agent on the E2E daemon,
// each alone in its workspace. E2E_WORKSPACE_NAME and E2E_OPENCODE_WORKSPACE_NAME are
// those workspaces' sidebar names.
// Deep links redirect to the home screen on a fresh load, so navigate through the sidebar.
const workspaceName = process.env.E2E_WORKSPACE_NAME;
const openCodeWorkspaceName = process.env.E2E_OPENCODE_WORKSPACE_NAME;

async function openWorkspace(page: Page, name: string) {
  await page.goto("/");
  // The app asks before running a plugin's client code on a fresh browser profile.
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  await allow.waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
  if (await allow.isVisible()) await allow.click();
  // Compact layout hides the sidebar behind a menu button.
  const openMenu = page.getByRole("button", { name: "Open menu" });
  const workspace = page.getByRole("button", { name, exact: true }).last();
  await expect
    .poll(async () => (await openMenu.isVisible()) || (await workspace.isVisible()), { timeout: 20_000 })
    .toBe(true);
  if (await openMenu.isVisible()) await openMenu.click();
  await workspace.click({ timeout: 20_000 });
  // Compact layout shows only the workspace name in the header, so wait for the composer instead of the agent title.
  await expect(page.getByPlaceholder(/^Message/)).toBeVisible({ timeout: 20_000 });
}

test("@usage-pill shows provider usage and context pills for a finished agent", async ({ page }, info) => {
  test.skip(!workspaceName, "E2E_WORKSPACE_NAME is required");

  await openWorkspace(page, workspaceName!);

  const usagePill = page.getByText(/^Claude \d+%\/\d+%$/);
  const contextPill = page.getByText(/^Ctx \d+%$/);
  await expect(usagePill).toBeVisible({ timeout: 30_000 });
  await expect(contextPill).toBeVisible();

  const usageLabel = (await usagePill.innerText()).trim();
  const contextLabel = (await contextPill.innerText()).trim();
  const contextAria = await page.getByLabel(/^Context window \d+% used$/).first().getAttribute("aria-label");

  // The context pill label and the host's accessibility label report the same percentage.
  expect(contextAria).toBe(`Context window ${contextLabel.replace("Ctx ", "")} used`);

  await info.attach("checkpoint.json", {
    contentType: "application/json",
    body: JSON.stringify({ check: "pills-visible", usageLabel, contextLabel, contextAria }),
  });
  await page.screenshot({ path: info.outputPath(`usage-pill-pills-${info.project.name}.png`) });
});

test("@opencode-go shows OpenCode Go usage and context pills without runtime errors", async ({ page }, info) => {
  test.skip(!openCodeWorkspaceName, "E2E_OPENCODE_WORKSPACE_NAME is required");

  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await openWorkspace(page, openCodeWorkspaceName!);

  const usagePill = page.getByText(/^OpenCode Go \d+%/);
  const usageButton = page.getByRole("button", { name: /^OpenCode Go/ }).last();
  const contextPill = page.getByText(/^Ctx \d+%$/);
  await expect(usagePill).toBeVisible({ timeout: 30_000 });
  await expect(contextPill).toBeVisible();

  const usageLabel = (await usagePill.innerText()).trim();
  const contextLabel = (await contextPill.innerText()).trim();
  const description = await usageButton.evaluate(
    (element) => element.getAttribute("aria-label") ?? element.getAttribute("title") ?? element.textContent ?? "",
  );
  const contextAria = await page.getByLabel(/^Context window \d+% used$/).first().getAttribute("aria-label");

  expect(usageLabel).toMatch(/^OpenCode Go \d+%/);
  // The host tooltip names the three Go allowance windows.
  expect(description).toContain("Rolling");
  expect(description).toContain("Weekly");
  expect(description).toContain("Monthly");
  expect(contextAria).toBe(`Context window ${contextLabel.replace("Ctx ", "")} used`);

  // Page errors are always a failure; console errors only matter on the usage path,
  // because other host features can log their own unrelated errors.
  const runtimeErrors = [
    ...pageErrors,
    ...consoleErrors.filter((line) => /usage-pill|opencode-go/i.test(line)),
  ];
  console.log(JSON.stringify({ pageErrors, consoleErrors, runtimeErrors }));
  expect(runtimeErrors).toEqual([]);

  await info.attach("opencode-go-checkpoint.json", {
    contentType: "application/json",
    body: JSON.stringify({
      check: "opencode-go-pills-visible",
      usageLabel,
      contextLabel,
      contextAria,
      description,
      pageErrors,
      consoleErrors,
    }),
  });
  await page.screenshot({ path: info.outputPath(`usage-pill-opencode-go-${info.project.name}.png`) });
});

// Requires one fixture agent on the "claude" provider and one on a "claude-2" profile whose
// CLAUDE_CONFIG_DIR is signed in to a different account. Emails come from the environment only.
const accountCases = [
  { workspace: process.env.E2E_WORKSPACE_NAME, email: process.env.E2E_CLAUDE_EMAIL },
  { workspace: process.env.E2E_CLAUDE2_WORKSPACE_NAME, email: process.env.E2E_CLAUDE2_EMAIL },
];

test("@claude-accounts shows each Claude agent the usage of its own account", async ({ page }, info) => {
  test.skip(
    accountCases.some((item) => !item.workspace || !item.email),
    "E2E_WORKSPACE_NAME, E2E_CLAUDE2_WORKSPACE_NAME, E2E_CLAUDE_EMAIL and E2E_CLAUDE2_EMAIL are required",
  );

  const observed: { case: number; usageLabel: string; matchesOwnAccount: boolean; showsOtherAccount: boolean }[] = [];
  for (const [index, item] of accountCases.entries()) {
    await openWorkspace(page, item.workspace!);
    const usagePill = page.getByText(/^Claude \d+%\/\d+%$/);
    await expect(usagePill).toBeVisible({ timeout: 30_000 });
    const usageButton = page.getByRole("button", { name: /^Claude/ }).last();
    const description = await usageButton.evaluate(
      (element) => element.getAttribute("aria-label") ?? element.getAttribute("title") ?? element.textContent ?? "",
    );
    const other = accountCases[1 - index].email!;
    observed.push({
      case: index + 1,
      usageLabel: (await usagePill.innerText()).trim(),
      matchesOwnAccount: description.includes(item.email!),
      showsOtherAccount: description.includes(other),
    });
    await page.screenshot({ path: info.outputPath(`usage-pill-claude-account-${index + 1}-${info.project.name}.png`) });
  }

  // Emails are redacted from evidence; only whether each pill names its own account is recorded.
  await info.attach("claude-accounts-checkpoint.json", {
    contentType: "application/json",
    body: JSON.stringify({ check: "claude-accounts", observed }),
  });
  for (const item of observed) {
    expect(item.matchesOwnAccount).toBe(true);
    expect(item.showsOtherAccount).toBe(false);
  }
});
