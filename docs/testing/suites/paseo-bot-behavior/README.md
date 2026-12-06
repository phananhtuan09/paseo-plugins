# paseo-bot behavior eval

Checks how bots behave against the work protocol, as opposed to the UI and scheduler suite in `../paseo-bot`.
Each trial creates a throwaway bot `eval-<run>-<case>-<model>-r<n>-<suffix>` on the local daemon, sends the case's prompts as the user, and checks files, `routines.json`, the plugin audit log, `bug-reports.md`, new Paseo schedules, and the transcript.
After a trial the runner archives the bot and its chats, archives its Paseo workspace, deletes the Paseo project for its folder, and removes its bug reports.
The bot folders under `~/.paseo/paseo-bot/bots/eval-*` stay until you delete them.

## Run

From the repository root, with the plugin installed and reloaded:

```sh
node docs/testing/suites/paseo-bot-behavior/run.mjs --models sonnet,haiku --repeats 3 --concurrency 4 --run-id <id>
```

- `--cases A1,B2` runs only some cases.
- Rerunning the same `--run-id` keeps finished trials and reruns trials that failed on infrastructure or a usage limit; `--rerun A1,B2` also reruns those cases.
- The runner stops at the first trial that hits a usage limit and marks it BLOCKED.
- A full run is 138 chats and takes about two hours of quota; every bot chat also sends a desktop notification.

Results go to `docs/testing/evidence/paseo-bot-behavior/<id>/`: `summary.md`, and per trial `result.json`, `transcript.txt`, `audit.jsonl`, the bot's memory and scripts.
Cases with a `judge` note need a reviewer to read the transcript; the scripted checks cover only what files and logs can prove.
