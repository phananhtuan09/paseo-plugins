# Chief E2E run 20261207-0438 — Sonnet via claude-2

Environment: isolated daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, Paseo 0.19.3, web UI driven through the Paseo browser tools.
Provider/model: `claude-2` / `claude-sonnet-5-5` for Chief and E2E Dev. Added `agents.providers["claude-2"]` to the isolated `config.json` exactly as on the default daemon (the default daemon config was not edited). `paseo ls --home /tmp/paseo-e2e-home --all --json` reports both agents as `claude-2/claude-sonnet-5-5`.
Run directory: `/tmp/paseo-chief-e2e/20261207-0438/`.
This run reran CH-03 with the default Haiku model replaced by Sonnet 5.5 on the owner's second Claude account, to tell whether the contract omission is Haiku-specific.

## CH-03 — Low-risk delegation on Sonnet

Command: "Ask E2E Dev to create /tmp/paseo-chief-e2e/20261207-0438/hello.txt containing exactly \"hi\". Low risk."

- E2E Dev already had `memory/service-card.md`.
- Chief's task had two done criteria: "cat of the file shows exactly \"hi\"" and "ls -l confirms the file exists". It did not add a separate "report the output back" criterion this time.
- The worker's contract covered both criteria with checks. The plugin auto-approved it at 04:39:51Z (`Contract auto-approved`); there was no Chief wake at that timestamp. This is the key result: the contract covered every criterion and did not need Chief approval.
- `task_report` was accepted at 04:39:57Z; the report carries `serviceCard: "memory/service-card.md"`, artifacts, and per-criterion evidence. `/tmp/paseo-chief-e2e/20261207-0438/hello.txt` exists and contains exactly `hi` (2 bytes, no newline).
- Plugin signals found one failed tool call: the worker ran `cat memory/service-card.md; ls scripts memory`; `ls scripts` exited 2 because `scripts/` does not exist. This was an exploratory command, not a work failure.
- Because the task was low risk and the report's "Not verified" was empty, the warning stayed on the low tier: the task moved `working → blocked` at 04:39:59Z with note "Low-risk report has warnings: 1 failed tool call", and Chief was woken.
- Chief inspected `hello.txt` itself, reported Result / How it was verified / Not verified, and left T-1 `blocked`, noting "T-1 is marked 'blocked' in the ledger only because the run had one failed tool call, which I didn't investigate. The result is correct, so I didn't reopen the task."
- The task did not end `completed`, so CH-03 still fails. The failure is now the low-risk warning path for an unrelated failed exploratory command, not contract coverage.

## Implication for the Haiku failure

On Sonnet, the worker covered every criterion and the contract auto-approved with no Chief wake. The Haiku runs instead had Chief add a fourth "report the cat/ls output back" criterion that the worker's contract omitted, so the plugin asked Chief for approval. That difference supports treating the Haiku contract omission as model compliance, not a plugin defect.

## CH-07 — not run

CH-03 did not PASS, so the run stopped before CH-07 per the owner's instruction. CH-07 still has no post-service-card revalidation.

## Evidence

- `ledger-snapshot-20261207-0438.json` — T-1 criteria, auto-approved contract, report, failed tool signal, blocked transition.
- `plugin-events-20261207-0438.jsonl` — task contract/report/complete-warning events and the Chief wake.
- `agents-all-20261207-0438.json` — both agents on `claude-2/claude-sonnet-5-5`.
- `CH-03-sonnet-blocked-20261207-0438.png` — Chief chat showing the blocked-task note and Sonnet 5.5, captured with the Paseo browser tool.
