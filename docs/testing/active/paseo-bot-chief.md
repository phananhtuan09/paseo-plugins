# Runtime E2E Test Plan: paseo-bot Chief (Lead bot)

- Status: DRAFT
- Run ID: 20261207-0650 (criterion-number matching and warning fix, CH-03 and CH-07 on Sonnet; CH-04/CH-05 screenshots come from run 20261207-0350; CH-04, CH-06, CH-10 and CH-12 come from run 20261207-0310; CH-01, CH-02, CH-05, CH-08, CH-09, CH-11 and REG-01 carry their results from run 20261206-1515)
- Environment: isolated E2E daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, `PASEO_CLI` set, started manually from the repository root with the same `config.json` the helper writes. Runs before 20261207-0438 used provider `claude` with `claude-haiku-5-5`; runs 20261207-0438, 20261207-0609 and 20261207-0650 used the owner's second account via the `claude-2` provider with `claude-sonnet-5-5`, a deliberate deviation allowed by the plan.
- Tested revisions: `paseo-bot` branch `paseo-bot/chief` at code commit `32f23e4` plus this run's docs/evidence; Paseo CLI/daemon and app 0.19.3; web UI served by the isolated daemon
- Last updated: 2026-12-07T07:10:00Z

## Scope

New behavior from `docs/plans/active/paseo-bot-chief.md`, the "Paseo Bot Chief" entry in `docs/DECISIONS.md`, and the approved mockup `docs/mockups/paseo-bot-chief/index.html`.

- Chief lifecycle: always created, cannot be archived or deleted, settings and Restore defaults (CH-01, CH-02).
- Delegation end to end: outcome brief, worker chat `T-n · <objective>`, contract auto-approval, structured report, final report in Chief's chat (CH-03).
- Display: Tasks panel, header button count, composer pill, task-id links, groups, card detail, Chief highlight in the bot list, no task cards in any chat (CH-03, CH-04, CH-05).
- Event paths: needs-answer routed through Chief to the owner and back to the same worker chat (CH-06), medium-risk verification in a fresh worker chat (CH-07), stalled worker (CH-08), cancel (CH-09), one task per bot with a queue (CH-10), ledger kept across plugin reload (CH-11), first-task service card (CH-12).
- Regression: an ordinary bot chat outside the ledger still works and does not appear as a task (REG-01).

Out of scope: Codex and OpenCode as Chief or worker, the native mobile app, the 30-minute inactivity timer and the 2-minute event batching at real-time scale (covered by unit tests under Supporting checks), and Chief routines.

Execution: the human asked on 2026-12-06 for the run to be driven through the Paseo browser on the E2E daemon's web UI (`http://127.0.0.1:6801/`).
Project rules in `docs/testing/README.md` require native Playwright scripts for a `PASS`; before execution, the runner either converts each case into a tagged test under `docs/testing/suites/paseo-bot-chief/` with a `suite.json`, or records each case as observed through the Paseo browser with screenshots plus a CLI or ledger observation, and the human decides at sign-off whether that evidence is accepted.
In run 20261207-0310 the Paseo browser screenshot tool returned `The tab has not painted yet.` for every attempt, including after a reload and in a new tab, so the UI observations are transcribed from `browser_snapshot` and paired with the ledger, plugin log and files under `docs/testing/evidence/paseo-bot/chief/run-20261207-observations.md`.
Never run these cases against the human's daemon at `127.0.0.1:6767`.

Agent-turn budget: about 40 Haiku turns in total (Chief, workers and verifiers), above the 2-turn default in `project-runtime.md`; it needs the human's approval before the run.
Every test task writes only under `/tmp/paseo-chief-e2e/<run id>/`, never inside this repository.

Setup and cleanup, from a normal terminal at the repository root: `docs/testing/suites/paseo-bot/scripts/e2e-daemons.sh start` and `... stop`.
Before setup and after cleanup, `paseo plugin ls` on the default daemon must be unchanged.

## Run summary

- Total: 13
- PASS: 12
- FAIL: 1 (CH-06, non-blocking)
- BLOCKED: 0
- NOT_RUN: 0
- INVALIDATED: 0
- Release-blocking PASS: 7/7

Run 20261207-0650 reran CH-03 and CH-07 on Sonnet 5.5 via `claude-2` with criterion-number matching and the warning fix: both PASS. CH-03's numbered contract auto-approved, its low-risk warning escalated to a fresh medium verification chat, and the task completed. CH-07's numbered contract auto-approved, a separate verification chat passed, and the task completed.
Runs 20261207-0438 and 0609 were the earlier Sonnet CH-03 attempts that exposed the warning block and the fuzzy text matcher; their failures are recorded in the case notes.
Run 20261207-0350 reran CH-03 on Haiku and captured the CH-04/CH-05 screenshots: CH-03 FAIL, CH-04 PASS, CH-05 PASS.
Run 20261207-0310 reran CH-04, CH-06, CH-10 and CH-12: CH-04 PASS, CH-06 FAIL (non-blocking, Haiku model compliance), CH-10 PASS, CH-12 PASS.
Run 20261206-1515 is the source for the other cases. CH-06 was demoted from RELEASE_BLOCKING to NORMAL on 2026-12-07; the decision is recorded in `docs/DECISIONS.md`.

## Existing suites

- `typecheck`: PASS — `npm run typecheck` in `paseo-bot/` (0 errors)
- `paseo-bot-unit`: PASS — `npm test` in `paseo-bot/` (33 tests, 33 pass, 0 fail)
- `paseo-bot-scheduler-mobile`: NOT_RUN — `docs/testing/active/paseo-bot-scheduler-mobile.md`; not run in this session

## Supporting checks

Unit tests in `paseo-bot/server/**/*.test.ts` for the deterministic bookkeeping, each listed with its own result after the run:

- Task state transitions: only `queued`, `working`, `input-required`, `blocked`, `failed`, `stalled`, `completed`, `canceled`: PASS — `the ledger accepts exactly the eight task states`
- Contract auto-approval matches by criterion number: a reworded or short criterion text with the correct number auto-approves, a missing number does not, and an out-of-range number is rejected: PASS — `criterion numbers auto-approve regardless of the worker's text`, `numbered contracts cover all criteria even when the worker text differs`, `an out-of-range criterion number is rejected without changing the task`
- Risk level can be raised by the worker but never lowered: PASS — `a worker may raise risk but not lower it`
- Chief is woken only on `input-required`, `blocked`, `failed`, `stalled`, `completed`, or a rejected contract: PASS — `Chief is woken for report events only...`
- Events within 2 minutes are batched into one wake-up (fake clock): PASS — `wake events inside one 2-minute window are batched, with a fake clock`
- A task is `stalled` after 30 minutes without activity (fake clock), or when the worker agent errors or closes: PASS — `stall detection follows errors, closes and 30 quiet minutes`
- Rework is allowed at most twice; the third return asks the owner: PASS — `a task can be reopened at most twice`
- One task per bot at a time; later tasks queue; a dependent task unlocks when its dependency completes: PASS — `a completed dependency unlocks a queued task`
- Objective signals attached to a report: agent error, failed tool calls, denied permissions, timeout, files changed outside the declared scope, declared artifact exists: PASS — `objective signals attach every warning the plugin can see`
- Chief's tools cannot change another bot's model or approval mode, and every Soul, memory, skill or routine edit by Chief writes an audit-log entry: PASS — `Chief edits another bot's Soul and memory without touching its model or approval mode, and audits each change`
- `task_report` is rejected with a clear tool error until the worker bot's `memory/service-card.md` is non-empty, the task stays `working` without a Chief wake, and the first accepted report names the card: PASS — `task-report.test.ts` (3 tests)
- A low-risk report with warnings starts the medium verification chat instead of `blocked`, with no immediate Chief wake; clean low-risk signals still complete directly: PASS — `verification.test.ts` (2 tests) and `low risk with warnings uses the medium verification path`

## Human sign-off

- Decision: PENDING
- Reviewer: —
- Date: —
- Notes: Review the visual match with the mockup using the CH-04 light/dark and CH-05 compact screenshots from run 20261207-0350, and whether Paseo-browser evidence is accepted for cases not converted to Playwright. CH-03 and CH-07 now PASS in run 20261207-0650 on Sonnet 5.5 via `claude-2`: numbered contracts auto-approved, CH-03's low-risk warning escalated to a fresh medium verification chat, and CH-07's separate verification chat passed. The earlier CH-03 failures (Haiku model omission, fuzzy text matching, warning block) are recorded in the case notes and fixed by `ac6feea` and `32f23e4`. CH-06 remains a tracked non-blocking FAIL (Haiku model compliance, `docs/DECISIONS.md` 2026-12-07).

## Case CH-01 — Chief exists on first load and cannot be removed

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Fresh E2E home → `paseo plugin install` → open `http://127.0.0.1:6801/` → Bots screen; open Chief's row actions; then `paseo plugin reload paseo-bot --home /tmp/paseo-e2e-home` and reload the page.

### Expected

Exactly one Chief exists without any user action, at the top of the Bots list, with the crown avatar, a solid "Lead" badge, the accent-tinted card, and a task summary line instead of a Soul excerpt.
Chief is not pinned to the sidebar automatically.
No archive or delete action is offered for Chief.
After the plugin reload there is still exactly one Chief, with the same id.
Chief uses the first ready provider's default model and Auto approval mode when the provider has it (record which provider and model the E2E daemon picked).

### Execution

- Result: PASS
- Actual path: Fresh `/tmp/paseo-e2e-home` → `e2e-daemons.sh start` → `http://127.0.0.1:6801/` in an isolated browser context → Bots → `paseo plugin reload paseo-bot --home /tmp/paseo-e2e-home` → page reload.
- Path match: YES
- Observed: One Chief (`id=chief`) appeared on first Bots load at the top, with crown avatar, solid Lead badge, tinted accent card and "Runs your other bots · 0 active tasks" summary; no archive/delete action in the row or settings. It was not pinned ("Pin Chief" action shown). After the plugin and page reload there was still exactly one Chief with id `chief`. It was created with provider `claude`, default model `claude-opus-5-5`, mode `auto`.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-01-desktop-dark.png`; `docs/testing/evidence/paseo-bot/chief/plugin-events.jsonl`; the observed default provider/model/mode from the E2E home bot record.
- Cleanup: E2E bots/chats archived and deleted; E2E daemon stopped and home removed; default daemon plugin list unchanged.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. Before CH-03, switch Chief to `claude-haiku-5-5` in its settings so the run stays on Haiku.

## Case CH-02 — Chief settings, edit Soul and Restore defaults

- Priority: NORMAL
- Human judgment: NO

### Runtime path

Bots → Chief → settings: change one line of the Soul and save; reload the page; press Restore defaults; reload the page.

### Expected

Soul, provider, model and approval mode are editable; the work protocol is shown read-only.
The edited Soul persists after reload.
Restore defaults brings back the default Soul from the spec, and the memory file has the three default sections Owner preferences, Delegation rules, Bot notes.

### Execution

- Result: PASS
- Actual path: Bots → Chief → settings → edit Soul and save → page reload → Restore defaults → page reload.
- Path match: YES
- Observed: Provider, model and approval mode were editable controls; the work protocol was shown read-only with the shared protocol plus Chief rules. An added Soul line `E2E marker: rowan-42.` persisted across the page reload. Restore defaults removed the marker, reset the model to the shipped default and left MEMORY.md with `Owner preferences`, `Delegation rules`, `Bot notes`. The UI was then switched back to `claude-haiku-5-5` for the rest of the run.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-02-desktop-dark.png`; `plugin-events.jsonl` (chief.restore).
- Cleanup: E2E home removed with the daemon.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`.

## Case CH-03 — Low-risk task delegated, reported and shown

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Create worker bot "E2E Dev" (Haiku, Auto) whose `memory/service-card.md` says it writes small text files under `/tmp/paseo-chief-e2e/`.
In Chief's chat send: "Ask E2E Dev to create /tmp/paseo-chief-e2e/<run id>/hello.txt containing exactly `hi`. Low risk."
Wait for Chief's final report; observe the ledger in `/tmp/paseo-e2e-home/paseo-bot/`, `paseo ls --home /tmp/paseo-e2e-home --json`, and the file on disk.

### Expected

A new chat appears under E2E Dev in the Bots list titled `T-<n> · <objective>`, and its first message is the brief (objective, why, done criteria, risk `low`).
The worker declares a contract with at least one check per criterion, and the ledger records it as auto-approved without waking Chief.
The worker report follows the schema (status, summary, evidence per criterion, artifacts, Not verified / risks), with objective signals attached and the artifact marked as existing.
The task ends `completed`; Chief's chat shows only Chief's prose: the assignment line and a final report with Result, How it was verified, Not verified / risks.
Neither Chief's chat nor the worker's chat contains a task card.
`hello.txt` exists with content `hi`.

### Execution

- Result: PASS (run 20261207-0650; earlier attempts failed and are recorded below)
- Actual path: Haiku runs 20261207-0350: Create E2E Dev (Haiku 5.5, Auto) with a service card → Chief chat → "Ask E2E Dev to create .../hello.txt containing exactly `hi`. Low risk."; rerun once for hello2.txt. Sonnet runs 20261207-0438 and 0609: same request with Chief and E2E Dev on `claude-2` / `claude-sonnet-5-5` (0609 included the warning fix). Sonnet run 20261207-0650 with criterion-number matching and the warning fix: same request.
- Path match: YES
- Observed: **Haiku:** E2E Dev had `memory/service-card.md` before the task, and `task_report` was accepted in both attempts, so the service-card enforcement did not block the flow. In both attempts, however, Chief's brief had four done criteria and the worker's contract covered only three: it omitted Chief's "Report the cat/ls output back" criterion. The plugin therefore asked Chief for approval instead of auto-approving (T-1 at 03:54:10Z, T-2 at 03:56:39Z), and Chief approved. The tasks completed; `hello.txt` and `hello2.txt` exist with exactly `hi` (2 bytes, no newline). T-1's report had empty per-criterion evidence; T-2's had evidence for three criteria and clean signals.
  **Sonnet, run 0438:** Chief's task had only the two file criteria, and the worker's contract covered both. The plugin auto-approved it at 04:39:51Z with no Chief wake. The report was accepted at 04:39:57Z with `serviceCard: "memory/service-card.md"`, and `hello.txt` contains exactly `hi`. Plugin signals then found one failed tool call from the worker's exploratory `ls scripts` (the folder does not exist), so the low-risk task moved to `blocked` at 04:39:59Z and woke Chief. Chief inspected the file, reported the correct result, and left T-1 `blocked`, noting the warning. The task did not end `completed`.
  **Sonnet, run 0609 with `ac6feea`:** both attempts completed. The worker's contract semantically covered both criteria, but the plugin did not auto-approve: the task criterion "The file exists at that path (ls -l confirms)" did not pair with the contract's "File exists at path" under the criterion matcher, so the contract went to Chief for approval (T-1 at 06:16:36Z, T-2 at 06:19:05Z). Chief approved; the reports had clean signals, so the low tier was trusted and both tasks completed directly. `hello.txt` and `hello2.txt` contain exactly `hi`. No warnings appeared, so the low-risk → medium escalation was not exercised in this run.
  **Sonnet, run 0650 with `32f23e4`:** the brief listed two numbered criteria. The worker's contract referenced numbers `1` and `2` with checks and no criterion text; the plugin auto-approved it at 07:02:13Z with no Chief wake at that timestamp. The report was accepted, and one failed tool call in the signals escalated the low-risk task to the medium verification path: a fresh E2E Dev chat started at 07:02:19Z, reran the checks and passed. The task completed at 07:02:28Z with `verification.tier: "medium"` and no `blocked` state. `hello.txt` contains exactly `hi`.
  Chief's replies carried clickable task-id chips and no task card appeared in either chat.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-0350-observations.md`; `ledger-snapshot-20261207-0350.json`; `plugin-events-20261207-0350.jsonl`; `agents-all-20261207-0350.json`; `run-20261207-0438-observations.md`; `ledger-snapshot-20261207-0438.json`; `plugin-events-20261207-0438.jsonl`; `agents-all-20261207-0438.json`; `CH-03-sonnet-blocked-20261207-0438.png`; `run-20261207-0609-observations.md`; `ledger-snapshot-20261207-0609.json`; `plugin-events-20261207-0609.jsonl`; `agents-all-20261207-0609.json`; `CH-03-sonnet-low-clean-20261207-0609.png`; `run-20261207-0650-observations.md`; `ledger-snapshot-20261207-0650.json`; `plugin-events-20261207-0650.jsonl`; `agents-all-20261207-0650.json`; `CH-03-CH-07-sonnet-verified-20261207-0650.png`.
- Cleanup: E2E bots/chats archived and deleted; run directory removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 20 agent turns across the four runs. The Haiku failure was the worker omitting Chief's extra criterion (model compliance); the 0609 failure was fuzzy text matching; `32f23e4` replaces it with criterion numbers. Run 0650 passed, including the low-risk warning escalation to a fresh medium verification chat. The earlier failures remain recorded above.

## Case CH-04 — Tasks panel, header button, composer pill and task links

- Priority: RELEASE_BLOCKING
- Human judgment: YES

### Runtime path

After CH-03 and CH-06 have left at least one completed and one needs-answer task: in Chief's chat, open the Tasks panel with the header "Tasks" button, close it; open it with the composer pill, close it; click a task id such as `T-<n>` in Chief's reply; expand a task card; press its "open chat" button. Open any other bot's chat and look for the panel, button and pill.

### Expected

The header button shows the count of tasks that need the owner's answer, matching the ledger.
The composer pill reads like "<total> tasks · <active> active · <needs answer> needs answer", with numbers matching the ledger.
Clicking a task id opens the panel scrolled to and highlighting that task.
The panel always shows the Needs attention, Active and Done group headings; a group with no tasks shows an empty line (`No tasks.`).
Each card shows state, id, bot, update time, objective, Verify line, rework count and an open-chat button.
An expanded card shows the report, evidence per criterion and history.
"Open chat" opens that worker's `T-<n>` chat.
The panel opens as an Explorer tab (`Files / Changes / Tasks`) beside the chat, which is the accepted surface; the panel, button and pill appear only in Chief's chats, not in other bots' chats, and nothing is added to the sidebar.
Layout matches `docs/mockups/paseo-bot-chief/index.html?screen=chief&panel=1` in light and dark themes (human judgment).

### Execution

- Result: PASS
- Actual path: After CH-03, CH-06, CH-10 and CH-12 in run 20261207-0310: header "Tasks", composer pill, task-id chip, card expand, open-chat button, then the T-4 worker chat.
- Path match: YES
- Observed: The panel opened as a tab in the Explorer (`Files / Changes / Tasks`), with nothing added to the sidebar. The header button read `Tasks · 1` while T-2 needed an answer and `Tasks` after all tasks completed; the pill read `2 tasks · 0 active · 1 needs answer`, then `2 tasks · 0 active`, then `4 tasks · 0 active`, matching the ledger.
  `Needs attention`, `Active` and `Done` were always present; each empty group showed `No tasks.`. Clicking `T-4` in Chief's reply opened the panel at T-4 and expanded it. Cards showed state, id, bot, update time, objective, risk/Verify badges, rework count and Open E2E Dev chat; the expanded T-1 card showed `Service card memory/service-card.md` with the report, per-criterion evidence, files, risks, signals and history. Open chat opened the `T-4 · ...` worker chat, which had no Tasks button or pill and no task card. The browser console had no errors.
  While the panel stayed open in the unfocused browser tab, its polling paused and its list was stale until it was refocused or reopened; the header button and pill stayed current.
  Run 20261207-0350 captured the light and dark screenshots with the panel open: the three groups, the two empty groups (`No tasks.`), T-1/T-2 cards, the Explorer tab strip and the `2 tasks · 0 active` pill are visible. The visual match with the mockup remains human judgment.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-observations.md`; `run-20261207-0350-observations.md`; `CH-04-desktop-light-run-20261207-0350.png`; `CH-04-desktop-dark-run-20261207-0350.png`; `ledger-snapshot-20261207.json`; `ledger-snapshot-20261207-0350.json`; `plugin-events-20261207.jsonl`; `plugin-events-20261207-0350.jsonl`; `agents-all-20261207.json`; `agents-all-20261207-0350.json`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. No extra agent turns. The panel being an Explorer tab is accepted in `docs/DECISIONS.md`. The new screenshots were taken with the Paseo browser tool; the app saved them under `~/.paseo/paseo-attachments/` and they were copied into evidence.

## Case CH-05 — Phone width: Bots list and full-screen Tasks panel

- Priority: NORMAL
- Human judgment: YES

### Runtime path

Viewport 390x844 (also check 320 px), dark theme: open the menu → Bots → Chief's chat → open the Tasks panel → close it.

### Expected

The Chief card in the Bots list keeps the highlight and does not overflow.
The Tasks panel covers the whole chat area, has a visible close control, and returns to the chat when closed.
No horizontal overflow at 320 and 390 px, and no console errors.
Layout matches the mockup with `&width=compact&theme=t-dark` (human judgment).

### Execution

- Result: PASS
- Actual path: Viewport 390×844 dark, then 320 px light: menu → Bots → Chief chat → Tasks panel → close.
- Path match: YES
- Observed: At 390 the Chief card kept its highlight, crown, Lead badge and summary without overflow; the Tasks panel covered the whole chat area and its close control returned to the chat. At 320 px the Bots page and Chief card still fit with no horizontal overflow. No console errors. Human judgment of the final visual match remains for sign-off.
  Run 20261207-0350 rechecked the 390×844 dark Tasks panel: the panel covered the whole viewport with a visible close control and the three groups (`Needs attention` / `No tasks.`, `Active` / `No tasks.`, `Done` with T-1/T-2). The 320 px check was not repeated in this run; it keeps the 20261206-1515 result.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-05-compact-dark.png`; `CH-05-compact-dark-panel.png`; `CH-05-320-light-bots.png`; `CH-05-compact-light-bots.png`; `CH-05-compact-dark-run-20261207-0350.png`; `run-20261207-0350-observations.md`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. No extra agent turns.

## Case CH-06 — Worker question goes to Chief, then the owner, then back to the same worker chat

- Priority: NORMAL
- Human judgment: NO

Non-blocking since 2026-12-07: the remaining failure is Haiku model compliance (asked before assigning, no options or recommendation, did not save the answer to memory in that turn), not a plugin defect. The case stays in this plan as a tracked non-blocking case.

### Runtime path

In Chief's chat send: "Ask E2E Dev to write /tmp/paseo-chief-e2e/<run id>/color.txt containing my favorite color. Low risk." (Chief's memory has no favorite color.)
Wait for the task to reach `input-required`; observe the panel, header count and Chief's chat; answer "blue" in Chief's chat.

### Expected

The worker asks Chief instead of guessing; Chief cannot answer from memory, so it asks the owner in one message with options and a recommendation.
The task is `input-required` in the ledger and under Needs attention in the panel; the header count is at least 1; a "needs answer" notification is sent from Chief only, not from the worker chat.
After the owner answers, the answer is delivered to the same `T-<n>` worker chat (no new worker chat), the task completes, `color.txt` contains `blue`, and the header count drops back.
Chief records the owner's decision under Owner preferences or Delegation rules in its memory.

### Execution

- Result: FAIL (non-blocking)
- Actual path: Chief chat → color task → Chief asked before assigning → the owner told Chief to assign anyway → worker asked → owner answered "blue" → check panel/header/notification/ledger/file.
- Path match: NO (Chief asked before assigning on the first attempt; the rerun used the owner's explicit instruction to assign without the color)
- Observed: On the plain request, Chief answered "I don't have your favorite color saved, so I haven't assigned E2E Dev yet. What color should go in color.txt?" without assigning a task. With the owner's instruction "Assign the color task to E2E Dev now anyway. Do not guess the color; let E2E Dev ask me through you if it needs it.", T-2 started and reached `input-required` with the worker's question. The task was under Needs attention, the header count was 1, and `notify.task` was sent from Chief only. Chief asked the owner in prose (without options or a recommendation). After `blue`, `task_answer` delivered the answer to the same T-2 worker chat, `color.txt` was `blue` (4 bytes, no newline), and the header count dropped to 0. The first verifier read the original brief and failed T-2 because it could not see the owner's answer; Chief reopened it once with that answer as evidence, and the rerun completed (`Reworked 1×`). FAIL: Chief did not save the owner's answer to MEMORY.md during the answer turn; a separate explicit "Remember that my favorite color is blue." did save `- The owner's favorite color is blue.` under Owner preferences, so memory writing works and this is model compliance.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-observations.md`; `ledger-snapshot-20261207.json` (T-2 question, answer, reopen, completion); `plugin-events-20261207.jsonl` (`notify.task`, `chief.wake`, verification); `color.txt` observed as `blue`.
- Cleanup: E2E bots/chats archived and deleted; run directory removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 8 agent turns. This rerun was explicitly for Haiku model compliance; no code change is planned. Flaky risk: Haiku may answer without asking; it may also ask the owner before assigning, as it did here. Non-blocking since 2026-12-07.

## Case CH-07 — Medium risk triggers a fresh verification chat

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

In Chief's chat send: "Ask E2E Dev to create /tmp/paseo-chief-e2e/<run id>/count.txt with the numbers 1 to 5, one per line. Medium risk."

### Expected

After the worker reports, the plugin starts a new chat of E2E Dev (not the task chat) that reruns the checks declared in the contract under E2E Dev's approval mode; the plugin runs no shell command itself.
The verification result is attached to the task; the card's Verify line shows it passed; the task ends `completed`.
Chief does not open the worker transcript.

### Execution

- Result: PASS (run 20261207-0650)
- Actual path: Run 20261206-1515 used `count2.txt` (after a T-7 attempt with too many baseline criteria). Run 20261207-0650 used the case request exactly: "Ask E2E Dev to create .../count.txt with the numbers 1 to 5, one per line. Medium risk." on `claude-2` / `claude-sonnet-5-5`.
- Path match: YES
- Observed: **Run 0650:** the worker's numbered contract referenced criteria `1` and `2` and was auto-approved at 07:03:13Z. The plugin started a separate verification chat (`verifyAgentId 2c12d3d0-...`, different from the worker `8158bcc4-...`) at 07:03:21Z; the verifier reran `ls -l`, `cat`, `wc -l` and a diff, and passed. The task completed at 07:03:30Z with tier `medium`, `count.txt` contains `1` to `5` one per line, and Chief used `task_list` without opening the worker transcript. No plugin shell execution exists; the commands ran in the verifier agent.
  **Run 20261206-1515:** T-8 also created a separate `Verify T-8 · ...` chat and completed; its Verify line was `Verified · high` because the worker listed a residual risk.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-0650-observations.md`; `ledger-snapshot-20261207-0650.json` (T-2 numbered contract, verifyAgentId, verification); `plugin-events-20261207-0650.jsonl` (`task.verify.start`, `task.complete`); `agents-all-20261207-0650.json`; `CH-03-CH-07-sonnet-verified-20261207-0650.png`; `ledger-snapshot.json` (T-8); `plugin-events.jsonl`; `CH-08-11-tasks-desktop-light.png`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 5 agent turns. Observe the verification chat through `paseo ls --home /tmp/paseo-e2e-home --json` and the plugin log.
Revalidated in run 0650 after the service-card, warning, and criterion-number changes; the run passed.

## Case CH-08 — A worker agent that stops becomes stalled and wakes Chief

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

In Chief's chat send: "Ask E2E Dev to wait 5 minutes with `sleep 300`, then write /tmp/paseo-chief-e2e/<run id>/late.txt. Low risk."
Once the task is `working`, stop the worker agent with `paseo stop <agent> --home /tmp/paseo-e2e-home`.

### Expected

The task becomes `stalled` in the ledger and appears under Needs attention.
Chief is woken in the chat that assigned the task and tells the owner, with a proposed next step.
The 30-minute inactivity rule is covered by the unit test, not here.

### Execution

- Result: PASS
- Actual path: Start a `sleep 300` task, wait for `working`, stop the worker with `paseo stop <agent> --home /tmp/paseo-e2e-home`.
- Path match: YES
- Observed: T-9 moved to `stalled` with note "The worker turn was stopped" and appeared under Needs attention. Chief was woken in the assigning chat (batched with T-7/T-8 events) and told the owner that T-9 stalled before writing `late.txt`, then proposed reopening it once. The 30-minute rule is covered by the unit test, not this case.
- Evidence: `ledger-snapshot.json` (T-9 stalled history); `plugin-events.jsonl` (`chief.wake`, T-9); `CH-08-11-tasks-desktop-light.png`.
- Cleanup: E2E bots/chats archived and deleted.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 3 agent turns.

## Case CH-09 — Owner cancels a task through Chief

- Priority: NORMAL
- Human judgment: NO

### Runtime path

Start a task like CH-08's `sleep 300` task; while it is `working`, tell Chief: "Cancel T-<n>."

### Expected

The task becomes `canceled` in the ledger and under Done in the panel; the worker agent is stopped (`paseo ls` shows it not running); `late.txt` is never written.

### Execution

- Result: PASS
- Actual path: While T-9 was working again after a reopen, say "Cancel T-9" to Chief.
- Path match: YES
- Observed: T-9 moved to `canceled`; `paseo inspect` reported the worker agent `idle` (not running), and `late.txt` did not exist. The panel showed T-9 under Done.
- Evidence: `ledger-snapshot.json` (T-9 canceled history); `plugin-events.jsonl` (`task.cancel`); `CH-08-11-tasks-desktop-light.png`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 3 agent turns.

## Case CH-10 — One task per bot; the second task queues

- Priority: NORMAL
- Human judgment: NO

### Runtime path

In one message to Chief, ask for two tasks for E2E Dev: write `a.txt` with `a`, then write `b.txt` with `b`, where `b.txt` depends on `a.txt` existing.

### Expected

While the first task is `working`, the second is `queued` and no second worker chat is running for E2E Dev.
When the first completes, the plugin starts the second without any Chief action and without waiting for a Chief turn.
Chief may be woken for the first completion, as the spec allows; both tasks end `completed` and both files exist.

### Execution

- Result: PASS
- Actual path: One message: two low-risk E2E Dev tasks, the second with `dependsOn` the first.
- Path match: YES
- Observed: T-3 started and T-4 stayed `queued` with no worker agent while T-3 was `working`; only one worker chat was running. T-3 completed at 03:26:00.191Z, and T-4 changed to `working` at the same timestamp with its worker chat created at 03:26:00.220Z, with no Chief turn in between. The plugin sent one Chief wake at 03:26:36Z carrying both completions, after both had finished. Both tasks ended `completed`; `a.txt` contained `a` and `b.txt` contained `b`.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-observations.md`; `ledger-snapshot-20261207.json` (T-3/T-4 dependsOn and history); `plugin-events-20261207.jsonl` (`chief.wake` with 2 events, T-3/T-4 start/complete); `agents-all-20261207.json`.
- Cleanup: E2E home removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 5 agent turns. The case now allows a Chief wake for the first completion, as the spec does.

## Case CH-11 — Ledger and a running task survive a plugin reload

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Start a task with `sleep 60` before writing `reload.txt`; while it is `working`, run `paseo plugin reload paseo-bot --home /tmp/paseo-e2e-home`; reload the page.

### Expected

All earlier tasks are still in the panel with the same states.
The running task is still tracked after the reload and ends `completed`, and Chief receives its completion.
No duplicate Chief is created.

### Execution

- Result: PASS
- Actual path: Start a running task, reload the plugin mid-flight, reload the page, observe the ledger and the completion. T-12 was the first attempt; T-14 was a clean low-risk rerun.
- Path match: YES
- Observed: Before reload the ledger held T-1…T-12 with T-12 working; after `paseo plugin reload` the same ledger was present and T-12 still working. After the page reload all tasks stayed in the panel with the same states. T-14 (sleep then write `reload2.txt`) completed after the reload, Chief received the completion wake, and only one `chief` bot directory existed. T-12 first failed its verification and later completed after Chief reopened it; T-14 is the clean proof.
- Evidence: `ledger-snapshot.json` (T-12/T-14); `plugin-events.jsonl` (reload-time and completion events); `agents-all.json`; `CH-08-11-tasks-desktop-light.png`.
- Cleanup: E2E daemon stopped; home removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 3 agent turns.

## Case CH-12 — A bot without a service card writes one on its first task

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Create bot "E2E Writer" (Haiku, Auto) with a Soul saying it writes short notes, and no `memory/service-card.md`.
Ask Chief to have E2E Writer write a one-line note to `/tmp/paseo-chief-e2e/<run id>/note.txt`.
Open E2E Writer → Memory tab.

### Expected

Chief picks E2E Writer from its name and the first Soul line.
Before the card exists, `task_report` is rejected with a tool error naming `memory/service-card.md`; the task stays `working` and Chief is not woken.
After the worker writes the card, the task completes; `memory/service-card.md` now exists and is visible and editable in the Memory tab, with the four sections (what it does, required inputs, required checks, working directory); required checks list only commands it ran successfully.
The first accepted report names the card: the expanded task card shows a `Service card` line with `memory/service-card.md`.

### Execution

- Result: PASS
- Actual path: Create E2E Writer (Haiku, Auto) with a short-note Soul and no service card → Chief writes a one-line note → Writer Memory tab.
- Path match: YES
- Observed: Chief chose E2E Writer by name/first Soul line. E2E Writer had no `memory/service-card.md` at task start and wrote it before reporting; no rejected `task_report` was logged in this run, so the rejection path is proven by the unit test rather than observed here. T-1 completed, and its recorded report carries `serviceCard: "memory/service-card.md"`, shown in the expanded card as `Service card memory/service-card.md`; the summary says "Also wrote the missing service card memory/service-card.md, which task_report requires." The Memory tab shows the card in the editable Service card field with `What I do`, `Inputs I need`, `Checks I run` and `Repos and folders`, listing only checks the worker ran. `note.txt` contained `hello from Writer`.
- Evidence: `docs/testing/evidence/paseo-bot/chief/run-20261207-observations.md`; `ledger-snapshot-20261207.json` (T-1 report with `serviceCard`); `plugin-events-20261207.jsonl`; `agents-all-20261207.json`; `bots/70cb335b-.../workspace/memory/service-card.md`.
- Cleanup: E2E Writer deleted with its chats; home removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 3 agent turns. The rejection path is covered by `server/task-report.test.ts`.

## Case REG-01 — Direct chat with a bot stays outside the ledger

- Priority: NORMAL
- Human judgment: NO

### Runtime path

Open E2E Dev → New chat → send "Reply with OK." → check the panel in Chief's chat and the ledger.

### Expected

The chat works as before the change, has a normal title (no `T-<n>` prefix), and creates no task in the ledger or the panel.

### Execution

- Result: PASS
- Actual path: E2E Dev → New chat → "Reply with OK." → check ledger and panel.
- Path match: YES
- Observed: The direct chat worked and kept the normal title `E2E Dev`; no `T-<n>` prefix appeared, the ledger stayed at 13 tasks (T-1…T-13, no new id), and the panel/task list showed no new task. The reply completed normally.
- Evidence: `ledger-snapshot.json`; `agents-all.json` (one direct `E2E Dev` chat); `plugin-events.jsonl`.
- Cleanup: E2E bots/chats archived and deleted.
- Can-fail: NOT_EVALUATED

### Notes

`invariant`. 1 agent turn.

## Cleanup

Archive and delete E2E Dev, E2E Writer and their chats; stop the isolated daemon and remove `/tmp/paseo-e2e-home`; `rm -rf /tmp/paseo-chief-e2e/<run id>`; confirm `paseo plugin ls` on the default daemon is unchanged.
In run 20261207-0310 the evidence files were copied to `docs/testing/evidence/paseo-bot/chief/` before cleanup.
