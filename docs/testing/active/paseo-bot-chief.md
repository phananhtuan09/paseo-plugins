# Runtime E2E Test Plan: paseo-bot Chief (Lead bot)

- Status: DRAFT
- Run ID: 20261206-1515
- Environment: isolated E2E daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, `PASEO_CLI` set, started with `docs/testing/suites/paseo-bot/scripts/e2e-daemons.sh start` from a normal terminal; test bots on provider `claude` with `claude-haiku-5-5` (Sonnet 5.5 only if Haiku cannot finish a flow)
- Tested revisions: `paseo-bot` working tree on branch `paseo-bot/chief`; Paseo CLI/daemon 0.19.2; web UI served by the isolated daemon
- Last updated: 2026-12-06T16:07:00Z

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
Never run these cases against the human's daemon at `127.0.0.1:6767`.

Agent-turn budget: about 40 Haiku turns in total (Chief, workers and verifiers), above the 2-turn default in `project-runtime.md`; it needs the human's approval before the run.
Every test task writes only under `/tmp/paseo-chief-e2e/<run id>/`, never inside this repository.

Setup and cleanup, from a normal terminal at the repository root: `docs/testing/suites/paseo-bot/scripts/e2e-daemons.sh start` and `... stop`.
Before setup and after cleanup, `paseo plugin ls` on the default daemon must be unchanged.

## Run summary

- Total: 13
- PASS: 9
- FAIL: 4
- BLOCKED: 0
- NOT_RUN: 0
- INVALIDATED: 0
- Release-blocking PASS: 5/8

## Existing suites

- `typecheck`: PASS — `npm run typecheck` in `paseo-bot/` (0 errors)
- `paseo-bot-unit`: PASS — `npm test` in `paseo-bot/` (25 tests, 25 pass, 0 fail)
- `paseo-bot-scheduler-mobile`: NOT_RUN — `docs/testing/active/paseo-bot-scheduler-mobile.md`; not run in this session

## Supporting checks

Unit tests in `paseo-bot/server/**/*.test.ts` for the deterministic bookkeeping, each listed with its own result after the run:

- Task state transitions: only `queued`, `working`, `input-required`, `blocked`, `failed`, `stalled`, `completed`, `canceled`: PASS — `the ledger accepts exactly the eight task states`
- Contract auto-approval only when every outcome criterion has at least one check and no risky action; otherwise Chief is woken: PASS — contract tests plus `a contract that is not auto-approved falls into blocked, which wakes Chief`
- Risk level can be raised by the worker but never lowered: PASS — `a worker may raise risk but not lower it`
- Chief is woken only on `input-required`, `blocked`, `failed`, `stalled`, `completed`, or a rejected contract: PASS — `Chief is woken for report events only...`
- Events within 2 minutes are batched into one wake-up (fake clock): PASS — `wake events inside one 2-minute window are batched, with a fake clock`
- A task is `stalled` after 30 minutes without activity (fake clock), or when the worker agent errors or closes: PASS — `stall detection follows errors, closes and 30 quiet minutes`
- Rework is allowed at most twice; the third return asks the owner: PASS — `a task can be reopened at most twice`
- One task per bot at a time; later tasks queue; a dependent task unlocks when its dependency completes: PASS — `a completed dependency unlocks a queued task`
- Objective signals attached to a report: agent error, failed tool calls, denied permissions, timeout, files changed outside the declared scope, declared artifact exists: PASS — `objective signals attach every warning the plugin can see`
- Chief's tools cannot change another bot's model or approval mode, and every Soul, memory, skill or routine edit by Chief writes an audit-log entry: PASS — `Chief edits another bot's Soul and memory without touching its model or approval mode, and audits each change`

## Human sign-off

- Decision: PENDING
- Reviewer: —
- Date: —
- Notes: Review release blockers, the visual match with the mockup (CH-04, CH-05), and whether Paseo-browser evidence is accepted for cases not converted to Playwright.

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

- Result: PASS
- Actual path: Create E2E Dev (Claude/Haiku 5.5, Auto) with a service card → Chief chat → "Ask E2E Dev to create .../hello.txt containing exactly `hi`. Low risk."
- Path match: YES
- Observed: A new E2E Dev chat titled `T-2 · Create .../hello.txt ...` appeared; its first message was the brief with objective, why, done criteria and `low` risk. The contract was auto-approved (`approved: true`) with no Chief wake at that timestamp. The report carried status, summary, evidence per criterion, artifacts and Not verified; signals were attached and the artifact existed. The task ended `completed`; Chief replied only in prose with Result / How it was verified / Not verified and the reply carried clickable task-id chips, no task card in either chat. `hello.txt` contained exactly `hi` (2 bytes, no newline). First attempt T-1 needed Chief approval because the matcher did not pair one rephrased criterion; the matcher was fixed and T-2 was the clean rerun.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-03-desktop-dark.png`; `ledger-snapshot.json` (T-2 contract, report, signals, verification); `plugin-events.jsonl` (T-2 `approved:true`, no wake at that second); `agents-all.json` (T-2 chat title).
- Cleanup: E2E bots/chats archived and deleted; run directory removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 4 agent turns.

## Case CH-04 — Tasks panel, header button, composer pill and task links

- Priority: RELEASE_BLOCKING
- Human judgment: YES

### Runtime path

After CH-03 and CH-06 have left at least one completed and one needs-answer task: in Chief's chat, open the Tasks panel with the header "Tasks" button, close it; open it with the composer pill, close it; click a task id such as `T-<n>` in Chief's reply; expand a task card; press its "open chat" button. Open any other bot's chat and look for the panel, button and pill.

### Expected

The header button shows the count of tasks that need the owner's answer, matching the ledger.
The composer pill reads like "<total> tasks · <active> active · <needs answer> needs answer", with numbers matching the ledger.
Clicking a task id opens the panel scrolled to and highlighting that task.
The panel groups tasks under Needs attention, Active and Done; each card shows state, id, bot, update time, objective, Verify line, rework count and an open-chat button.
An expanded card shows the report, evidence per criterion and history.
"Open chat" opens that worker's `T-<n>` chat.
The panel, button and pill appear only in Chief's chats, not in other bots' chats; nothing is added to the sidebar and no new tab exists.
Layout matches `docs/mockups/paseo-bot-chief/index.html?screen=chief&panel=1` in light and dark themes (human judgment).

### Execution

- Result: FAIL
- Actual path: After CH-03, CH-06 and later tasks: header "Tasks", composer pill, task-id chip, card expand, open-chat button, then an E2E Dev chat.
- Path match: YES
- Observed: The header button and composer pill opened the panel; the pill read `14 tasks · 0 active` and the header count matched the ledger (0 needing an answer). Clicking `T-14` opened the panel at T-14. Cards showed state, id, bot, update time, objective, risk/Verify badges, rework count and Open E2E Dev chat, and expanded to report, per-criterion evidence and history. Open chat opened the `T-14 · ...` worker chat. No Tasks button or pill appeared in the E2E Dev chat, nothing was added to the sidebar, and the browser console had no errors. FAIL: the `Active` group heading was absent when no task was active, and the panel itself is a tab in the Explorer (`Files / Changes / Tasks`), which conflicts with the expected "no new tab exists"; this is the closest surface the tested Paseo app offers for an agent panel.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-04-desktop-light.png`; `CH-04-desktop-dark.png`; `CH-06-header-count-desktop-dark.png`; `ledger-snapshot.json`; no console errors.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. No extra agent turns. Screenshot names: `paseo-bot-chief-CH-04-desktop-<theme>.png`.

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
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-05-compact-dark.png`; `CH-05-compact-dark-panel.png`; `CH-05-320-light-bots.png`; `CH-05-compact-light-bots.png`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. No extra agent turns.

## Case CH-06 — Worker question goes to Chief, then the owner, then back to the same worker chat

- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

In Chief's chat send: "Ask E2E Dev to write /tmp/paseo-chief-e2e/<run id>/color.txt containing my favorite color. Low risk." (Chief's memory has no favorite color.)
Wait for the task to reach `input-required`; observe the panel, header count and Chief's chat; answer "blue" in Chief's chat.

### Expected

The worker asks Chief instead of guessing; Chief cannot answer from memory, so it asks the owner in one message with options and a recommendation.
The task is `input-required` in the ledger and under Needs attention in the panel; the header count is at least 1; a "needs answer" notification is sent from Chief only, not from the worker chat.
After the owner answers, the answer is delivered to the same `T-<n>` worker chat (no new worker chat), the task completes, `color.txt` contains `blue`, and the header count drops back.
Chief records the owner's decision under Owner preferences or Delegation rules in its memory.

### Execution

- Result: FAIL
- Actual path: Chief chat → color task → worker asks → owner answers → check panel/header/notification/ledger/file.
- Path match: YES
- Observed: E2E Dev asked through `task_report` (T-5 and T-6), Chief asked the owner in prose, the tasks were `input-required` in the ledger and under Needs attention, and the header count reached 1. `notify.task` from Chief was sent for T-6 (the worker chats sent none). After "blue", the answer went to the same T-5 chat, `color.txt` was `blue`, T-5 completed, and the header count dropped. FAIL: Chief did not save "favorite color is blue" to MEMORY.md during the answer turn; it did so only after a separate explicit prompt. The duplicate T-6 also failed verification because its verifier could not confirm the earlier question exchange, while the file itself was correct.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-06-header-count-desktop-dark.png`; `ledger-snapshot.json` (T-5, T-6, needsUser, question, memory edit); `plugin-events.jsonl` (`notify.task`); `color.txt` observed as `blue` during the run.
- Cleanup: E2E bots/chats archived and deleted; run directory removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 6 agent turns. Flaky risk: Haiku may answer without asking; if so, rerun once and record both attempts.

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

- Result: PASS
- Actual path: Chief chat → "Ask E2E Dev to create .../count2.txt with lines 1 to 5. Medium risk." (after a T-7 attempt with too many baseline criteria).
- Path match: YES
- Observed: For T-8 (risk `medium`) the plugin created a separate `Verify T-8 · ...` chat of E2E Dev, the verifier reran `cat`/`wc -l` and reported, the Verify line showed `Verified · high` (high because the worker listed a residual risk), and the task ended `completed`. No plugin shell execution exists; the commands ran in the verifier agent. Chief used `task_list` and did not open the worker timeline. T-7 first failed because the verifier required before/after baselines; the verifier prompt was tightened and T-8 passed.
- Evidence: `ledger-snapshot.json` (T-8 verification + verifyAgentId); `plugin-events.jsonl` (`task.verify.start`, `task.complete`); `CH-08-11-tasks-desktop-light.png`.
- Cleanup: E2E home/daemon removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 5 agent turns. Observe the verification chat through `paseo ls --home /tmp/paseo-e2e-home --json` and the plugin log.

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
When the first completes, the plugin starts the second without waking Chief in between; both end `completed` and both files exist.

### Execution

- Result: FAIL
- Actual path: One message: two low-risk E2E Dev tasks, the second with `dependsOn` the first.
- Path match: YES
- Observed: T-10 was `working` and T-11 `queued` on the same bot; only one worker chat was running. When T-10 completed the plugin started T-11 without any Chief action; both ended `completed` and `a.txt`/`b.txt` existed with `a`/`b`. FAIL: the plugin sent a Chief wake at 15:49:16 between the two completions (the spec requires a wake on every completion), so "without waking Chief in between" was not met; no Chief turn was needed to start T-11.
- Evidence: `ledger-snapshot.json` (T-10/T-11 dependsOn and history); `plugin-events.jsonl` (`chief.wake` 15:49:16, T-10/T-11 start/complete); `agents-all.json`.
- Cleanup: E2E home removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 6 agent turns.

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
The task completes; `memory/service-card.md` now exists and is visible and editable in the Memory tab, with the four sections (what it does, required inputs, required checks, working directory); required checks list only commands it ran successfully.
The task report mentions the card in one line.

### Execution

- Result: FAIL
- Actual path: Create E2E Writer (Haiku, Auto) with a short-note Soul and no service card → Chief writes a one-line note → Writer Memory tab.
- Path match: YES
- Observed: Chief chose E2E Writer by name/first Soul line, the task completed, `note.txt` contained `hello from Writer`, and the report did not mention a service card. FAIL: `memory/service-card.md` did not exist for E2E Writer after the first task, and the Memory tab showed an empty service-card editor. The four required sections and successful-check list were therefore absent.
- Evidence: `docs/testing/evidence/paseo-bot/chief/CH-12-writer-memory-light.png`; `ledger-snapshot.json` (T-13 report); `agents-all.json`.
- Cleanup: E2E Writer deleted with its chats; home removed.
- Can-fail: NOT_EVALUATED

### Notes

`new-behavior`. About 4 agent turns.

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

Archive and delete E2E Dev, E2E Writer and their chats; run `e2e-daemons.sh stop`; `rm -rf /tmp/paseo-chief-e2e/<run id>`; confirm `paseo plugin ls` on the default daemon is unchanged.
