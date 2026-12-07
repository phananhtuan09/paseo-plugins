# Chief E2E run 20261207-0609 — low-risk warning fix, Sonnet via claude-2

Environment: isolated daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, Paseo 0.19.3, Paseo browser tools.
Provider/model: `claude-2` / `claude-sonnet-5-5` for Chief and E2E Dev (`paseo ls --home /tmp/paseo-e2e-home --all --json`), using the `agents.providers["claude-2"]` entry added only to the isolated config.
Code under test: branch `paseo-bot/chief` with the low-risk warning escalation; the plugin was installed from this source after the change.
Run directory: `/tmp/paseo-chief-e2e/20261207-0609/`.

## CH-03 — two attempts, both completed but not auto-approved

Request: "Ask E2E Dev to create .../hello.txt containing exactly \"hi\". Low risk." (T-1), then the same request for `hello2.txt` (T-2).

Both attempts:

- E2E Dev had `memory/service-card.md`; `task_report` was accepted; the report named the service card and carried per-criterion evidence.
- The worker's contract semantically covered both task criteria (file exists via `ls -l`; `cat` shows exactly `hi`).
- The plugin did **not** auto-approve: Chief's criterion was phrased "The file exists at that path (ls -l confirms)" while the contract said "File exists at path". The criterion matcher required most meaningful words to match and scored this below its threshold, so the contract went to `blocked` for Chief's approval (T-1 at 06:16:36Z, T-2 at 06:19:05Z). Chief approved both.
- The report signals were clean (`failedTools: 0`, `warnings: []`), so the low tier was trusted and each task completed directly (`Low risk; report trusted with clean signals`). `hello.txt` and `hello2.txt` both contain exactly `hi` (2 bytes, no newline).
- Because there were no warnings, this run did **not** exercise the new low-risk → medium escalation. That behavior is covered by the unit tests (`verification.test.ts`, `task-logic.test.ts`).

Result: **FAIL** against CH-03's Expected, because the contract was not auto-approved without waking Chief in either attempt. The failure is the matcher's handling of a rephrased criterion, not the warning fix and not the service-card enforcement.

## Implication for the earlier Haiku result

The Haiku attempts omitted one of Chief's criteria from the contract entirely. On Sonnet the contract covers every criterion, which supports the earlier conclusion that the Haiku omission is model compliance. The Sonnet rerun still fails the case because the matcher is sensitive to wording; this is a separate, reproducible weakness on this request.

## CH-07 — not run

CH-03 did not PASS, so the run stopped before CH-07. The new warning path has unit-test coverage but no E2E coverage from this run.

## Evidence

- `ledger-snapshot-20261207-0609.json` — T-1/T-2 criteria, contract approval, clean signals, low-tier completion.
- `plugin-events-20261207-0609.jsonl` — contract approvals, reports, completion wakes.
- `agents-all-20261207-0609.json` — both agents on `claude-2/claude-sonnet-5-5`.
- `CH-03-sonnet-low-clean-20261207-0609.png` — Chief chat showing T-2 completed with clean low-risk signals, captured with the Paseo browser tool.
