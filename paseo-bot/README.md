# paseo-bot

Personal bots inside Paseo.
Each bot has a SOUL (role and style), a provider and model, an approval mode, a self-maintained `MEMORY.md`, its own skills, and routines that run on a schedule.
The plugin also ships one built-in **Chief** bot that leads the other bots.

- A "Bots" sidebar entry opens the bot list and shows one status icon for the most urgent state of any bot (running, waiting for approval, needs an answer, failed).
  Bots pinned with the pin button in the bot list get their own collapsible sidebar rows with a status icon; pressing one shows its 5 newest chats with status icons, and pressing a chat opens it. A "N more bots" row opens the full list.
- When a bot chat finishes a turn, fails, or waits for approval, the plugin sends a Paseo notification that opens that chat.
  Each bot expands to its chats (real Paseo agents, opened in Paseo's own agent view), sorted by recent activity.
- Chats run in a hidden per-bot working directory (a background workspace), shared by all chats of that bot.
- Every chat loads four layers: a shared work protocol, the bot's SOUL, the first 200 lines or 24 KB of `MEMORY.md`, and the bot's skills.
  The bot keeps subject details in `memory/<topic>.md` files indexed in `MEMORY.md`, and a chat that starts with `MEMORY.md` over the limit is told to reorganize it first.
- Routines (cron with time zone, every 1 to 1440 minutes, or once) start a new chat per run and skip a run while the previous one is still working or waiting for approval.
  They fire on schedule with no app open, also right after `paseo plugin reload`.
  Every bot chat also gets `routine_*` and `skill_*` agent tools (added by the plugin's `agent.open.before` hook), so a bot creates, changes, runs and checks its own routines and edits its own skills.
  After `routine_run_now`, a bot waits with `routine_wait`, which returns when the run's chat finishes (up to 300 seconds per call) with the run and the chat's last message, instead of sleeping in the shell.
  Until Paseo hands the plugin a daemon handle, a due routine starts through the `paseo` CLI (`paseo run`), and the plugin's `agent.create.before` hook adds the bot's system prompt to that agent.

## Chief

The plugin always creates one Chief bot on the first daemon call that can list providers.
It uses the first ready provider's default model and Auto approval mode when the provider has one, cannot be archived or deleted, is listed first with a crown avatar and a solid "Lead" badge, and is not pinned automatically.
Its settings expose its Soul, provider, model and approval mode plus a read-only protocol and **Restore defaults**, which resets the Soul, the model and the three starting memory sections (`Owner preferences`, `Delegation rules`, `Bot notes`) while keeping tasks and memory the owner added.

Chief delegates outcomes to other bots with the `task_assign` tool:

- A task has goal, why, done criteria, risk (`low`, `medium`, `high`), inputs and optional dependencies, and lives in `<daemon home>/paseo-bot/tasks.json` with the states `queued`, `working`, `input-required`, `blocked`, `failed`, `stalled`, `completed` and `canceled`.
- The plugin opens a new chat of the receiving bot titled `T-<n> · <objective>` and gives it `task_contract` and `task_report` tools.
  The brief numbers the done criteria, and `task_contract` references each by its 1-based number with at least one check; optional criterion text is not used for approval.
  A contract is auto-approved when every done criterion number has a check and no risky action is declared; otherwise Chief is woken to decide.
  A `completed` report is rejected until the contract is approved.
  A worker may raise the risk level but not lower it.
- One bot runs one task at a time; later tasks queue and a task starts when its dependencies complete.
- A working task becomes `stalled` when its agent errors, closes, or shows no activity for 30 minutes.
- Chiefs gets one wake message per Chief chat per 2-minute window, carrying every event in that window. It answers with `task_answer`, asks the owner with `task_ask_user`, reopens with `task_reopen` (at most twice), cancels with `task_cancel`, or deletes a completed or canceled task with `task_archive` when the owner asks.
- Low risk trusts a report with clean plugin signals; a low-risk report with a plugin warning is escalated to the medium path instead of blocking. Medium risk starts a fresh chat of the same bot to rerun the declared checks under that bot's approval mode; high risk adds a fresh-context review by the same bot. A non-empty "Not verified / risks" does not raise the tier; it reaches Chief with the completion, and Chief decides whether to reopen. The plugin never runs a check itself.
- The plugin attaches objective signals to each report: agent outcome, failed tool calls, denied permissions, timeouts, files changed outside the declared scope, and missing declared artifacts.
  A tool call the agent harness refused before running it (such as Claude Code blocking a standalone `sleep`) is not counted as a failed tool call.
- Chief may also read and change another bot's service card, Soul, memory, skills and routines with `bot_*` tools, and read another bot's routine runs and their chat ids with `bot_routine_runs`; and every such change is written to the audit log. It cannot change another bot's model or approval mode.

Each bot has a service card at `memory/service-card.md`: what it can do, the inputs it needs, the checks it must run and its working folders.
Chief picks bots from these cards (or from the bot name and first Soul line when a bot has none), and the owner edits the card in the bot's Memory tab.
A bot without a card writes one on its first task and lists only checks it has actually run.
The plugin rejects `task_report` with a tool error until the card exists and is not empty, so the task stays `working` and Chief is not woken; the bot's first accepted report names the card.

Chief's chats show only its prose. The **Tasks** header button, the composer pill ("N tasks · N active · N needs answer") and task ids in a reply open the Tasks panel as an Explorer tab, always grouped Needs attention / Active / Done with an empty line in a group that has no tasks; each card shows the state, id, bot, update time, objective, verification line, rework count and an open-chat button, and expands to the report, evidence and history.
  A completed or canceled card has a **Delete** button that asks for confirmation, then hides the task from the panel, the pill and Chief's `task_list` and archives the task's worker, verify and review chats; the task stays in `tasks.json`.
On a phone the panel covers the chat.
Task chats appear in the bot list like any other chat and contain no task card.
The owner is notified only through Chief, never by a worker task chat.

Bot data lives on the daemon host in `<daemon home>/paseo-bot/bots/<bot id>/`; the task ledger is `<daemon home>/paseo-bot/tasks.json`.
An audit log is written to `<daemon home>/paseo-bot/logs/<YYYY-MM-DD>.jsonl` and kept 30 days: chats opened and created, routine runs and status changes, task events, Chief wakes, bot tool calls, setting changes from the app, and errors with their stack and an `err_…` id.
It records names and ids, not memory or skill contents.
When a bot tool hits an unexpected error, the bot gets `paseo-bot plugin error err_…` and files a report with `report_plugin_bug` into `<daemon home>/paseo-bot/bug-reports.md`.

## Prerequisites

- The Paseo daemon runs on this machine, and the daemon process can run the `paseo` CLI (through `$PASEO_CLI` or `PATH`); scheduled routines use it when no app is open.
- Node.js and npm are installed.
- The daemon version satisfies `requirements.paseo` in `paseo-plugin.json` (`>=0.19.0`; `workspaceLayout` and the panel tab id, the newest APIs the plugin uses, first appear there); check it with `paseo daemon status --json`.
- Plugins are enabled on the daemon: the root `"pluginsEnabled": true` field in `<daemon home>/config.json`.
  If it is false or missing, ask the human before enabling it, because plugins are trusted, unsandboxed code.
  After enabling, run `paseo reload --json` and require `pluginsEnabled` in `appliedPaths`.

## Install

Run from this directory:

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin ls
```

The plugin must show `running` with no error.
Paseo loads the plugin from this directory, so keep the source in place after installing.
If `paseo-bot` is already installed from another directory, ask the human before running `paseo plugin remove paseo-bot`, because removing deletes the plugin's saved settings.

## Update

```bash
npm install
npm run typecheck
npm test
paseo plugin reload paseo-bot
```

Do not restart the daemon to load source changes; a restart kills running agents.

## Verify

1. `paseo plugin ls paseo-bot` shows `running`, and `paseo plugin logs paseo-bot` shows `Plugin ready` with no errors.
2. Open the Paseo app, select "Bots" in the sidebar, and create a bot with a name, SOUL and provider.
3. Press "New chat".
   A Paseo agent opens; `paseo ls --json` lists it with the label `paseo-bot=<bot id>`.
4. Tell the bot "remember that I like tea".
   `<daemon home>/paseo-bot/bots/<bot id>/workspace/MEMORY.md` gets the line, and a new chat knows it.
5. In the bot's Routines tab, create a routine and press "Run now"; a new chat and a run-history row appear.
   In a bot chat, ask the bot to create a routine and run it once; it calls `routine_save` and `routine_run_now`, and the routine and its run appear in the Routines tab.
6. Unattended scheduling: run `paseo plugin reload paseo-bot`, close every Paseo window and tab, and let a "Run once" routine fall due.
   `paseo plugin logs paseo-bot` shows `starting "<bot> · <routine>" through the paseo CLI`, and `paseo ls --background --json` lists the new agent with the labels `paseo-bot` and `paseo-bot-run`.
7. Chief: open Bots and check that Chief is first, highlighted, and has no archive or delete action.
   Open a Chief chat, ask it to have a worker bot create a small file under `/tmp/`, and check that a `T-<n> · <objective>` worker chat appears, the task reaches `completed`, and the Tasks button/pill shows it.
   Ask a question Chief cannot answer from memory to see the "needs answer" path.

## Troubleshooting

- `Invalid plugin RPC method`: an RPC name in `shared/contracts.ts` uses characters other than lowercase letters, digits, dots, hyphens and underscores.
- New chat is disabled: the bot's provider is disabled or unavailable in Paseo; enable it or edit the bot.
- A routine run fails with a `paseo` CLI error: the plugin runs the CLI from `$PASEO_CLI` (set by the desktop daemon) or `paseo` on `PATH`; check that it works with `paseo ls`.
- Chief is missing: it is created on the first daemon call that can list providers; make sure at least one provider is enabled and ready, then reopen Bots.
- A task is stuck in `queued`: its bot has another active task or its dependencies are not `completed`; check `<daemon home>/paseo-bot/tasks.json` and the Tasks panel.
- Read plugin output with `paseo plugin logs paseo-bot`, and the full history in `<daemon home>/paseo-bot/logs/`.
- To fix a bot-reported bug, open `<daemon home>/paseo-bot/bug-reports.md`, take the `err_…` id of the entry, and search the log files for it to get the stack trace.

## Remove

```bash
paseo plugin remove paseo-bot
```

This keeps the source directory and the bot data in `<daemon home>/paseo-bot/`; delete that folder to erase all bots.
Past bot chats stay in Paseo's agent history.

## Known limits

- Bots run only on the host where the plugin is installed.
- The Tasks panel uses Paseo's agent panel; on the tested Paseo app it opens as an Explorer tab rather than a separate aside, and the composer pill/header button registrations are per Chief chat.
- A plugin timeline row under a Chief reply carries the clickable task ids, because Paseo's Markdown renderer cannot open a panel from inline text.
- The shared skill library, `/learn`, reviewed skill proposals, periodic memory cleanup, delegating long coding work to project agents, webhooks, daily logs, memory undo, and bot import/export remain deferred to phase 2.
