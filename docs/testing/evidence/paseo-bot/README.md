# paseo-bot runtime evidence

Evidence from the E2E runs of paseo-bot phase 1 on branch `feat/paseo-bot`.
It is a record of these runs, not product authority; the intended behavior is in `docs/plans/active/paseo-bot.md`.

## Environment

- Date: 2026-12-03.
- The human's local Paseo 0.18.2 daemon (desktop-managed, `pluginsEnabled` on), with the plugin installed from `paseo-bot/` and loaded only with `paseo plugin reload paseo-bot`; the daemon was never restarted.
- Bots used Claude Haiku 5.5 in Auto mode.
- UI driven by Playwright (headless Chromium) on `https://app.paseo.sh` connected to the daemon at `127.0.0.1:6767`, at desktop 1360×900 and compact 390×844.
  The Paseo browser tool connected but its tab never painted a frame, so Playwright replaced it.
- Host-side checks used files under `~/.paseo/paseo-bot/bots/<id>/` and `paseo ls`, `paseo logs`, `paseo inspect`, `paseo workspace ls`, `paseo plugin logs`.
- Test bots, chats and hidden workspaces were deleted or archived afterwards.

## Result

`npm run typecheck` and `npm test` (6 cron tests) passed in `paseo-bot/`; `paseo plugin ls` showed `running` with no errors in `paseo plugin logs paseo-bot`.

| Flow | Result | Evidence |
| --- | --- | --- |
| 1. Create bot, pixel avatar, Reroll | pass | `bot.json` held the chosen name, SOUL, `claude` / `claude-haiku-5-5` / `auto`; four Rerolls gave four different patterns; an 800×400 upload was stored as a 256×256 PNG (`file avatar.png`). |
| 2. New chat in a hidden per-bot workspace | pass | New chat opened a Paseo agent labelled `paseo-bot=<id>` with cwd `<bot>/workspace`; the workspace appears only in `paseo workspace ls --background` (`background: true`); the agent listed the Work protocol, Soul and Memory file layers and followed the SOUL sign-off. |
| 3. Memory write, recall, edit, conflict | pass | The bot wrote both facts to `MEMORY.md` and a new chat recalled them without reading files; the Memory tab showed the counter, the unsaved badge, saved edits to the file, refused to overwrite an outside change (conflict banner, file kept the outside line), reloaded, and warned past 200 lines. |
| 4. Per-bot skills | pass | A created skill and a skill copied from `~/.claude/skills` were written to `<bot>/skills/` and synced to `workspace/.claude/skills/`; a chat invoked the created skill (`TEA-RITUAL-OK`) and listed both; delete asked for confirmation and removed both copies. |
| 5. Routines | pass | The editor showed the live cron summary and blocked an invalid cron, an unknown time zone, an interval of 3 and a past run-once time; Run now started a chat; a second Run now during the run was `skipped`; the pause switch changed `paused` in `routines.json` both ways; a question routine ended `needs_answer`; Stop run set the run to `stopped` and the agent to idle; history showed 10 runs and "Show 2 older runs". |
| 6. Archive and delete | pass | Archiving moved the bot to the Archived filter and hid New chat; routines forced overdue while archived fired no run in 50 s; Delete stayed disabled until archived, asked for confirmation, removed the bot folder and kept its 6 chats in Paseo; archiving a chat from the list archived the agent. |
| Unattended scheduler | pass | After `paseo plugin reload paseo-bot` with no Paseo browser tab or Playwright client open, a run-once routine fired on time: the plugin log shows `starting "Unattended · Final once" through the paseo CLI`, the agent carried both labels in the bot's hidden workspace, answered with the bot's name and the secret word from `MEMORY.md` (system prompt applied by the `agent.create.before` hook), and the run ended `done`. |
| Provider disabled | pass | The provider was disabled in the daemon config and reloaded with `paseo reload`; the bot row showed the warning and New chat was locked (`aria-disabled`); Run now and a due scheduled run (cron every minute) both ended `error` with "Provider is disabled" and no agent; after the config file was restored byte for byte (same SHA-256) New chat unlocked. |
| Skip while waiting for permission | pass | A bot in Always Ask mode was asked to run `touch`; the run showed Waiting for approval with a pending permission; Run now again was `skipped` ("Previous run is still working or waiting for permission"); Stop run set it `stopped`, cleared the permission and the file was never created. |
| Avatar by image URL | pass | An invalid scheme kept "Use URL" disabled; an https URL set and saved to `bot.json` rendered in the Bots list, settings header and form, and survived a fresh page load. |

## Screenshots

All in `screenshots/`, light theme, taken after the final button-size change.
Each image is cropped to the plugin content area only, so the Paseo sidebar, other workspaces and agents, and local paths are not visible.
The Skills screenshots stop above "Copy from this machine" because that list shows the human's own skill names.
The human's unrelated bot is hidden from the Bots list screenshots.

- `bots-list-threads-{desktop,compact}`: bot rows with avatar, model, last activity and the needs-attention badge; expanded threads with status dots, relative time and the routine tag.
- `general-new-desktop`: the New bot form.
- `general-bottom-{desktop,compact}`: Runtime dropdowns, the save bar, the collapsed work protocol and the Danger zone.
- `memory-{desktop,compact}`: the `MEMORY.md` editor with the line and KB counter.
- `skills-{desktop,compact}`, `skill-editor-{desktop,compact}`: bot skills and the skill editor modal.
- `routine-editor-{desktop,compact}`, `routine-editor-invalid-{desktop,compact}`: the routine editor with the selected preset chip and live summary, and the inline cron error.
- `routine-delete-confirm-{desktop,compact}`: the delete confirmation.
- `routines-running-desktop`, `routines-history-{desktop,compact}`: a running run with the stop control, and history with "Needs answer" highlighted next to Open chat.
- `provider-disabled-bots-list-{desktop,compact}`: the warning on a bot whose provider is disabled, with New chat locked.
- `provider-disabled-routine-runs-{desktop,compact}`: Run now and a scheduled run recorded as Failed with the reason.
- `permission-skip-runs-{desktop,compact}`: a run Waiting for approval, with the next run Skipped.
- `avatar-url-settings-{desktop,compact}`, `avatar-url-bots-list-{desktop,compact}`: an image URL avatar in the settings header and form, and in the Bots list.

## Findings fixed during the runs

- Dialogs crashed on compact layouts (`UiContext missing`) because Paseo renders the modal as a sheet outside the plugin tree; fixed by re-providing the context inside the modal.
- The off-state routine switch was invisible in dark mode, "Running" and "Done" shared one colour, two back arrows showed on compact, and the segmented control and switch were under 40 px; all fixed and re-checked.
- Primary buttons were heavier than Paseo's own; they now measure 32 px with a 13 px label on desktop, the same height as Paseo's settings buttons, with a 40 px touch target on compact through `hitSlop`.

## Not covered

- Providers other than Claude as chat targets (Codex and OpenCode are enabled but were not exercised; the provider-disabled check used another provider) and the native iOS and Android apps; compact was checked only at 390 px in the browser.
- A routine run that fails inside the provider after the agent started (only the pre-start provider error was tested).
- Screenshots in dark mode were viewed during the run but are not kept here.
- The compact screenshots were reviewed by the agent, not by a human.
