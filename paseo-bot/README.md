# paseo-bot

Personal bots inside Paseo.
Each bot has a SOUL (role and style), a provider and model, an approval mode, a self-maintained `MEMORY.md`, its own skills, and routines that run on a schedule.

- A "Bots" sidebar entry opens the bot list and shows one status icon for the most urgent state of any bot (running, waiting for approval, needs an answer, failed).
  Bots pinned with the pin button in the bot list get their own collapsible sidebar rows with a status icon; pressing one shows its 5 newest chats with status icons, and pressing a chat opens it. A "N more bots" row opens the full list.
- When a bot chat finishes a turn, fails, or waits for approval, the plugin sends a Paseo notification that opens that chat.
  Each bot expands to its chats (real Paseo agents, opened in Paseo's own agent view), sorted by recent activity.
- Chats run in a hidden per-bot working directory (a background workspace), shared by all chats of that bot.
- Every chat loads four layers: a shared work protocol, the bot's SOUL, the first 200 lines or 24 KB of `MEMORY.md`, and the bot's skills.
  The bot keeps subject details in `memory/<topic>.md` files indexed in `MEMORY.md`, and a chat that starts with `MEMORY.md` over the limit is told to reorganize it first.
- Routines (cron with time zone, every 5 to 1440 minutes, or once) start a new chat per run and skip a run while the previous one is still working or waiting for approval.
  They fire on schedule with no app open, also right after `paseo plugin reload`.
  Every bot chat also gets `routine_*` and `skill_*` agent tools (added by the plugin's `agent.open.before` hook), so a bot creates, changes, runs and checks its own routines and edits its own skills.
  Until Paseo hands the plugin a daemon handle, a due routine starts through the `paseo` CLI (`paseo run`), and the plugin's `agent.create.before` hook adds the bot's system prompt to that agent.
- Bot data lives on the daemon host in `<daemon home>/paseo-bot/bots/<bot id>/`.
- An audit log is written to `<daemon home>/paseo-bot/logs/<YYYY-MM-DD>.jsonl` and kept 30 days: chats opened and created, routine runs and status changes, bot tool calls, setting changes from the app, and errors with their stack and an `err_…` id. It records names and ids, not memory or skill contents.
- When a bot tool hits an unexpected error, the bot gets `paseo-bot plugin error err_…` and files a report with `report_plugin_bug` into `<daemon home>/paseo-bot/bug-reports.md`.

## Prerequisites

- The Paseo daemon runs on this machine, and the daemon process can run the `paseo` CLI (through `$PASEO_CLI` or `PATH`); scheduled routines use it when no app is open.
- Node.js and npm are installed.
- The daemon version satisfies `requirements.paseo` in `paseo-plugin.json` (`>=0.18.2`); check it with `paseo daemon status --json`.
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

## Troubleshooting

- `Invalid plugin RPC method`: an RPC name in `shared/contracts.ts` uses characters other than lowercase letters, digits, dots, hyphens and underscores.
- New chat is disabled: the bot's provider is disabled or unavailable in Paseo; enable it or edit the bot.
- A routine run fails with a `paseo` CLI error: the plugin runs the CLI from `$PASEO_CLI` (set by the desktop daemon) or `paseo` on `PATH`; check that it works with `paseo ls`.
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
- Teams, shared skill library, `/learn`, webhooks, import/export and the other phase 2 items in `docs/plans/active/paseo-bot.md` are not built.
