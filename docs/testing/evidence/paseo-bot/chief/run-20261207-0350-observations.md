# Chief E2E run 20261207-0350 — observations

Environment: isolated daemon `127.0.0.1:6801`, home `/tmp/paseo-e2e-home`, Paseo 0.19.3, web UI driven through the Paseo browser tools.
Every test agent used `claude/claude-haiku-5-5` (Chief and E2E Dev).
Run directory: `/tmp/paseo-chief-e2e/20261207-0350/`.
This run reran CH-03 and captured the CH-04/CH-05 screenshots after the service-card enforcement; CH-07 was not rerun because CH-03 failed.

## CH-03 — Low-risk delegation, report and display

E2E Dev had a service card before the task started (`memory/service-card.md`; `What it does`, `Required inputs`, `Required checks`, `Working folders`).
The worker's `task_report` was accepted in both attempts only after the card existed; no service-card rejection was logged.

Attempt 1 (T-1):

- A `T-1 · Create .../hello.txt ...` chat appeared; its first message was the brief.
- Chief's brief had 4 done criteria; the worker's contract covered 3 (it omitted Chief's "Report the cat and ls -l output back" criterion), so the plugin correctly asked Chief for approval instead of auto-approving. Chief approved at 03:54:14Z.
- The report was accepted at 03:54:19Z with `serviceCard: "memory/service-card.md"`; its `criteria` evidence list was empty.
- Plugin signals found 1 failed tool call; verification ran at the high tier (two criterion checks passed) and the task completed at 03:54:35Z.
- `/tmp/paseo-chief-e2e/20261207-0350/hello.txt` exists and contains exactly `hi` (2 bytes, no newline).
- Chief's final report shows Result / How it was verified / Not verified, and no task card in either chat.

Attempt 2 (T-2):

- The second request produced T-2; the worker's contract again omitted the same 4th criterion from Chief's brief, so the plugin asked Chief and approved at 03:58:12Z instead of auto-approving.
- The report was accepted at 03:58:20Z with `serviceCard: ""` (T-2 is not the bot's first accepted report), per-criterion evidence for 3 of the 4 task criteria, and clean plugin signals.
- Verification passed at the high tier and the task completed at 03:58:37Z.
- `/tmp/paseo-chief-e2e/20261207-0350/hello2.txt` exists and contains exactly `hi` (2 bytes, no newline).

Result: **FAIL** against the case's Expected, because the contract was not auto-approved without waking Chief in either attempt. The service-card enforcement itself did not block the report; the failure is Chief adding a reporting criterion that the worker's contract does not cover.

## CH-04 — Tasks panel screenshots (rerun of the display case)

Captured in the Chief chat with the Tasks panel open and T-1/T-2 completed:

- `CH-04-desktop-light-run-20261207-0350.png` — 1600×1092, light theme, Paseo browser tool.
- `CH-04-desktop-dark-run-20261207-0350.png` — 1600×1092, dark theme, Paseo browser tool.

Both show the Explorer tab strip (`Files / Changes / Tasks`), the panel with `Needs attention` / `No tasks.`, `Active` / `No tasks.`, `Done` with T-1 and T-2 (Completed, Low risk, Verified · high, Open E2E Dev chat), the header Tasks button, and the composer pill `2 tasks · 0 active`.

The Paseo browser screenshot tool painted and returned the images; the PNGs are stored by the desktop app under `~/.paseo/paseo-attachments/` and were copied into this evidence folder.
Chrome DevTools MCP was used briefly as a fallback while locating the saved Paseo images; the saved evidence files are the Paseo-browser captures.

## CH-05 — Compact screenshot (rerun of the display case)

- `CH-05-compact-dark-run-20261207-0350.png` — 390×844, dark theme, Paseo browser tool (viewport resized to 390×844).

The Tasks panel covers the whole viewport with a visible close control; it shows `Needs attention` / `No tasks.`, `Active` / `No tasks.`, and `Done` with T-1/T-2. No horizontal overflow was observed.

## CH-07 — not rerun

Stopped after CH-03 failed, per the owner's instruction. CH-07 keeps its result from run 20261206-1515; it has not been revalidated after the service-card enforcement.
