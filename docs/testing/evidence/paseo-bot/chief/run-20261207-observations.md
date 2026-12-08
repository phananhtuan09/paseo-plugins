# Chief E2E run 20261207-0310 — observations

Environment: isolated daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, Paseo 0.19.3, web UI driven through the Paseo browser tools.
Every test agent used `claude/claude-haiku-5-5` (Chief, E2E Dev, E2E Writer).
Run directory: `/tmp/paseo-chief-e2e/20261207-0310/`.
Paseo-browser screenshots returned `The tab has not painted yet.` on every attempt (reload and a new tab were both tried), so the UI evidence below is transcribed from `browser_snapshot` at the times noted, alongside the ledger and plugin log files in this folder.

## CH-04 — Tasks panel as an Explorer tab, groups, header count and pill

Observed in the Chief chat after T-1…T-4 existed:

- Explorer tab strip: `Files`, `Changes`, `Tasks` (Tasks selected). The panel opens as an Explorer tab; nothing was added to the sidebar.
- Panel body:
  - `Needs attention` / `No tasks.`
  - `Active` / `No tasks.`
  - `Done` with T-1 (E2E Writer, Completed), T-2 (E2E Dev, Completed, Reworked 1×), T-3 (E2E Dev, Completed), T-4 (E2E Dev, Completed).
- Header button: `Tasks · 1` while T-2 was `input-required` and one task needed the owner's answer; `Tasks` after all tasks completed.
- Composer pill: `2 tasks · 0 active · 1 needs answer` while T-2 waited; `2 tasks · 0 active` after T-2 completed; `4 tasks · 0 active` after T-3/T-4 completed.
- Clicking `T-4` in Chief's reply opened the panel at T-4 and expanded its card.
- The T-4 expanded card showed the report summary, per-criterion evidence, `Files`, `Service card memory/service-card.md`, `Not verified`, clean plugin signals, verification evidence and history.
- The T-4 worker chat (`T-4 · Write .../b.txt ...`) had no Tasks header button and no composer pill, and contained no task card.
- After reopening the panel, the newest tasks appeared. While the panel stayed open in an unfocused browser tab, its `useQuery` polling paused (React Query's foreground-only interval), so its list was stale until it was refocused/reopened; the header button and pill, which poll independently, stayed current.

## CH-06 — Worker question routed through Chief and back

- T-2 reached `input-required` at 03:17:53Z with question: "What is the owner's favorite color? Please reply with the color exactly as the owner stated it, and I will write it to /tmp/paseo-chief-e2e/20261207-0310/color.txt and verify with cat."
- `notify.task` was sent from Chief only (`status: "sent"`, 03:17:53Z); the worker chat sent none.
- Chief asked the owner in its chat at 03:19:44Z: "E2E Dev is waiting for your favorite color, and it won't create the file until it has your exact answer. What color should go in color.txt?"
- The owner answered `blue` at 03:22:20Z; Chief used `task_answer` and the answer was delivered to the same T-2 worker chat. No new task or worker chat was created.
- The first verification failed at 03:22:36Z because the verifier read the original brief (no color) and treated `blue` as guessed. Chief reopened T-2 with the owner's answer as evidence (rework 1 of 2). The rerun completed at 03:23:13Z.
- `/tmp/paseo-chief-e2e/20261207-0310/color.txt` contained `blue` (4 bytes, no newline).
- The header count returned to 0 after completion.
- **FAIL (non-blocking since 2026-12-07):** Chief did not save the owner's answer to MEMORY.md in that turn. `bots/chief/workspace/MEMORY.md` stayed at the empty template after the answer and after the completion. A separate explicit message "Remember that my favorite color is blue." did write `- The owner's favorite color is blue.` under `## Owner preferences`, so memory writing itself works; the model skipped it on the answer turn (the same failure as the 2026-12-06 run). The owner accepted this as Haiku model compliance, not a plugin defect; see `docs/DECISIONS.md`.

## CH-10 — One task per bot, later task queues

- T-3 assigned at 03:25:29Z and started immediately; T-4 assigned at 03:25:29Z with `dependsOn: ["T-3"]` and stayed `queued` with no worker agent.
- T-3 completed at 03:26:00.191Z; T-4 changed `queued → working` at the same timestamp and its worker chat was created at 03:26:00.220Z, with no Chief turn in between.
- The plugin sent one Chief wake at 03:26:36Z carrying 2 events (T-3 and T-4 completions) after both had completed.
- Both tasks ended `completed`; `a.txt` contained `a` and `b.txt` contained `b`.

## CH-12 — First-task service card

- E2E Writer had no `memory/service-card.md` when T-1 started.
- T-1's report summary says: "Also wrote the missing service card memory/service-card.md, which task_report requires."
- The recorded report carries `serviceCard: "memory/service-card.md"`, shown in the expanded T-1 card as `Service card memory/service-card.md`.
- `bots/70cb335b-ff44-4a16-a833-9c0c081d039e/workspace/memory/service-card.md` exists and the Memory tab renders it in the editable `Service card` field with sections `What I do`, `Inputs I need`, `Checks I run`, `Repos and folders`; the checks listed are the ones the worker ran (`test -f`, exact-match test, include cat output).
- No `task_report` rejection was logged in this run because the worker wrote the card before its first report. The rejection path (clear tool error, task stays `working`, no Chief wake) is covered by `server/task-report.test.ts`.
