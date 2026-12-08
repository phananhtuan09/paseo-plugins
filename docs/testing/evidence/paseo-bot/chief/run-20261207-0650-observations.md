# Chief E2E run 20261207-0650 — criterion numbers and warning escalation, Sonnet

Environment: isolated daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, Paseo 0.19.3, Paseo browser tools.
Provider/model: `claude-2` / `claude-sonnet-5-5` for Chief, E2E Dev and the verifier (`paseo ls --home /tmp/paseo-e2e-home --all --json`).
Code under test: branch `paseo-bot/chief` with criterion-number contract matching and the low-risk warning escalation, installed from source after the change.
Run directory: `/tmp/paseo-chief-e2e/20261207-0650/`.

## CH-03 — PASS

Request: "Ask E2E Dev to create /tmp/paseo-chief-e2e/20261207-0650/hello.txt containing exactly \"hi\". Low risk."

- E2E Dev had `memory/service-card.md` before the task.
- Chief's brief listed two numbered criteria. The contract referenced numbers `1` and `2` only, with checks and no criterion text. The plugin auto-approved it at 07:02:13Z (`approved: true`), with no Chief wake at that timestamp. The text matcher is gone; a reworded criterion would no longer matter.
- The report was accepted with the service card named and the artifact present.
- Plugin signals found one failed tool call, so the low-risk task escalated to the **medium** verification path: a fresh E2E Dev chat started at 07:02:19Z, reran the checks and passed. The task completed at 07:02:28Z with `verification.tier: "medium"` and note "Checks passed in a fresh chat".
- `hello.txt` contains exactly `hi` (2 bytes, no newline). No `blocked` state occurred.
- Chief's final report shows Result / How it was verified / Not verified and the task-id chips.

This run exercised both fixes: number-based auto-approval and low-risk warning escalation.

## CH-07 — PASS

Request: "Ask E2E Dev to create /tmp/paseo-chief-e2e/20261207-0650/count.txt with the numbers 1 to 5, one per line. Medium risk."

- The contract referenced numbers `1` and `2` with checks and was auto-approved at 07:03:13Z (`approved: true`).
- The plugin started a separate verification chat (`verifyAgentId 2c12d3d0-...`, different from the worker `8158bcc4-...`) at 07:03:21Z; it reran the checks and passed. The task completed at 07:03:30Z with tier `medium`.
- `count.txt` contains `1` through `5`, one per line.
- Chief used `task_list` to read the ledger and did not open the worker transcript; its final report relied on the worker's and verifier's output.

## Evidence

- `ledger-snapshot-20261207-0650.json` — T-1/T-2 numbered contracts, auto-approval, signals, verification and history.
- `plugin-events-20261207-0650.jsonl` — auto-approved contracts, verification starts, completions and wakes.
- `agents-all-20261207-0650.json` — Chief, worker and verifier on `claude-2/claude-sonnet-5-5`.
- `CH-03-CH-07-sonnet-verified-20261207-0650.png` — Chief chat showing T-2 completed with `Verified: medium`, captured with the Paseo browser tool.
