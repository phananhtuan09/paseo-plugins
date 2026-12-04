# Runtime E2E Test Plan: paseo-bot unattended scheduler and phone layout

- Status: COMPLETED
- Run ID: 418dc599-f138-40f6-b288-deefa8a6e014
- Environment: isolated E2E daemons on this Mac: `127.0.0.1:6801` (home `/tmp/paseo-e2e-home`, `PASEO_CLI` set) and `127.0.0.1:6803` (home `/tmp/paseo-e2e-nocli-home`, no `PASEO_CLI`, no `paseo` on `PATH`), Paseo 0.19.1, Claude Haiku 5.5
- Tested revisions: head 34d5acf
- Last updated: 2026-12-04T17:37:20Z

## Scope

Existing `paseo-bot` behavior, with no change set, kept as a re-runnable suite.
It covers the gaps the PR listed as not verified, except Codex and OpenCode, which are out of scope by the human's decision.

- Unattended scheduler through the `paseo` CLI: a due run-once routine fires after every client is closed and the plugin is reloaded, with `$PASEO_CLI` available (SCH-01) and with neither `$PASEO_CLI` nor `paseo` available (SCH-02).
- Phone layout: the web UI under an iPhone 14 profile with touch on Chromium, plus overflow checks at 320, 360 and 390 px (MOB-01).

Out of scope: Codex and OpenCode chats, the native mobile app (a human runs `docs/testing/suites/paseo-bot/NATIVE-MOBILE-CHECKLIST.md`), and flows already covered by the earlier ad-hoc run in `docs/testing/evidence/paseo-bot/`.
Agent turns: SCH-01 uses 1 and MOB-01 uses 1, within the approved limit of 4.
Decisions taken from the human on 2026-12-04: phone emulation plus a manual checklist for the native app; with no CLI available a due run ends as `error` with no agent and the plugin stays `running`.

Setup and cleanup, from a normal terminal at the repository root: `docs/testing/suites/paseo-bot/scripts/e2e-daemons.sh start` and `... stop`.

## Run summary

- Total: 3
- PASS: 3
- FAIL: 0
- BLOCKED: 0
- NOT_RUN: 0
- INVALIDATED: 0
- Release-blocking PASS: 2/2

## Existing suites

- typecheck: PASS — passes on head; no base run
- paseo-bot-unit: PASS — 6 cron tests pass on head; no base run

## Supporting checks

- `docs/testing/suites/paseo-bot/NATIVE-MOBILE-CHECKLIST.md` on a real phone: NOT_RUN — needs a human with the native app; Playwright cannot drive it

## Human sign-off

- Decision: ACCEPTED
- Reviewer: tuanp6905@gmail.com
- Date: 2026-12-05
- Notes: Accepted by the human after reviewing the run 5 report. The native mobile checklist is still a manual step and was not run.

## Case SCH-01 — Due routine fires through the paseo CLI with no app open
- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Bots → New bot (Haiku, Auto) → Routines → New routine "Once", due in 2 minutes → close the browser → `paseo plugin reload paseo-bot` → scheduler tick with no daemon handle → plugin starts the agent through `paseo run` → `agent.create.before` hook adds the bot's system prompt → run ends → a fresh browser opens run history.

### Expected

The plugin log shows the run started through the paseo CLI, the agent has the `paseo-bot-run` label, its answer to "What is your name?" contains the bot name (system prompt applied), `runs.json` has status `done` and a fresh page shows `Done`. The bot is archived and deleted afterwards.

### Execution

- Result: PASS
- Actual path: UI create bot + once routine -> close client -> paseo plugin reload -> scheduler tick -> paseo run -> runs.json / paseo ls / UI history
- Path match: YES
- Observed: All five checks matched: plugin log shows the run started through the paseo CLI, the agent carried the `paseo-bot-run` label, `runs.json` status `done`, the answer contained the bot name (system prompt applied), a fresh page showed `Done`.
- Evidence: bundle `/tmp/rte-runs/run5` (results.json, trace), plugin log line `starting "<bot> · Due once" through the paseo CLI`
- Cleanup: COMPLETE
- Can-fail: NOT_REQUIRED

### Notes

Classified `invariant`: existing behavior, no base revision (the plugin does not exist on `main`).
Run 4 failed on `paseo workspace create` requiring `--isolation` on Paseo 0.19.1; the human authorized a fix (`paseo-bot/server/chat.ts`, `--isolation local`), uncommitted at run 5, so the tested head is a dirty tree.

## Case SCH-02 — Due routine with no CLI ends as an error
- Priority: RELEASE_BLOCKING
- Human judgment: NO

### Runtime path

Same as SCH-01 on the daemon at port 6803, started through a launcher copy that does not set `PASEO_CLI` and with a `PATH` without `paseo` (the stock launcher always sets `PASEO_CLI`); the scheduler tick cannot start the CLI.

### Expected

The run is recorded with status `error` and a note saying the CLI could not be started (not any other error), no agent with the `paseo-bot-run` label exists, the plugin stays `running`, and a fresh page shows `Failed`. The bot is archived and deleted afterwards.

### Execution

- Result: PASS
- Actual path: UI create bot + once routine -> close client -> paseo plugin reload -> scheduler tick -> CLI start fails -> runs.json / paseo ls / UI history
- Path match: YES
- Observed: All six checks matched: status `error`, note `spawn paseo ENOENT`, no agent with the `paseo-bot-run` label, plugin still `running`, a fresh page showed `Failed`. Run 4 of this case passed on the wrong path (`--isolation` error with `PASEO_CLI` still set) and was not counted.
- Evidence: bundle `/tmp/rte-runs/run5`; daemon 6803 process env had `PASEO_CLI` empty and `PATH=/tmp/paseo-e2e-nocli-bin:/usr/bin:/bin`
- Cleanup: COMPLETE
- Can-fail: NOT_REQUIRED

### Notes

The expected outcome comes from the human's answer on 2026-12-04; `docs/DECISIONS.md` does not state it.

## Case MOB-01 — Bots, routine editor and a run on a phone-sized touch screen
- Priority: NORMAL
- Human judgment: NO

### Runtime path

iPhone 14 profile on Chromium (touch) → open the menu → Bots → New bot → Routines → New routine (every 1440 minutes) → tap Run now → run history; then open and cancel the routine editor at 320, 360 and 390 px.

### Expected

No Back button in the compact layout, the run ends `Done` in the UI and in `runs.json`, no horizontal overflow at any of the three widths, the primary button is at least 32 px tall, and no console errors. The bot is archived and deleted afterwards.

### Execution

- Result: PASS
- Actual path: iPhone 14 profile on Chromium -> Bots -> New bot -> Routines -> New routine -> tap Run now -> run history; overflow at 320/360/390
- Path match: YES
- Observed: All eight checks matched: no Back button, run `Done` in the UI and `done` in `runs.json`, no horizontal overflow at 320, 360 and 390 px, primary button at least 32 px, no console errors.
- Evidence: bundle `/tmp/rte-runs/run5` (results.json, trace, screenshots)
- Cleanup: COMPLETE
- Can-fail: NOT_REQUIRED

### Notes

The 40 px touch target comes from `hitSlop`, which the DOM does not expose, so it is checked only on the native device through the checklist.
