# Radar PR #14 — QC report

Date: 2026-12-20 · Branch: `feat/radar` · Plugin: `radar` (running from this repo, Paseo 0.22.1)

## How this was tested

Code was read first (`radar.ts`, `panel.tsx`, `scope.ts`, `session.tsx`, `filters.tsx`, `preferences.ts`, tests) and a test plan was derived from the README claims before any live run.
`npm run typecheck` and `npm test` pass locally (28 unit tests).
Live E2E ran in the Paseo Browser tab on the hosted web client (https://app.paseo.sh) connected to this daemon, at 853px desktop width, then resized to 480px and 360px.
A disposable live session `Radar QC test session` (7b6b31a0, opencode Muse Ember 1.1, workspace `nextjs-kanban`) was created for real send paths and archived after testing.
Four report round trips, one direct-message stale test, one Radar draft send, one warning-dismiss cycle and one payload rendering test were executed against that session.
Native permission approval was never triggered (no pending-permission session was available live).

## Verdict

Do not merge yet.
Two reproduced major defects (BUG-01, BUG-02) contradict the PR's own claims, and the Hỏi agent gating contradicts the README (BUG-03).
The core flows (filtering, tabs, drafts, stale protection, report apply, dismiss, mark-seen) work live.

## Bugs found

### BUG-01 · Major · Session-row actions overflow the 320px panel

Severity: major (affects the default desktop layout).

At the default docked Explorer width (320px) a row with three badges overflows horizontally and the `Chi tiết` button is clipped off-panel.
Measured live: inner `scrollWidth` 359 vs `clientWidth` 320, button right edge at 892px in an 853px viewport.
The badges container inside the row (`panel.tsx`, `SessionBadges` + `Chi tiết` row) does not shrink, so wrapped badges keep max-content width beside the button.
At 480px and 360px overlay widths the same rows fit, so this is specific to the 320px docked width — exactly the compact case the PR claims to have verified with a simulated SDK.

### BUG-02 · Major · Hỏi agent report traffic appears as new activity in `Mới`

Severity: major (breaks a documented invariant).

After confirming a report on an idle session that had been marked seen, the session appeared in the `Mới` (Catch Me Up) tab with the report's `recentChanges` text and the report timestamp, although no real work happened between.
This contradicts README: "Report traffic does not ... count as new activity for the Catch Me Up checkpoint".
The unit test for this ("ignores report-only traffic after marking seen") passes because its fixtures contain only user/assistant entries.
Likely cause: `evidence()` builds the version from `entries.at(-1)` of the filtered list, and `withoutReportTraffic` only removes the report user/assistant entries, so non-message entries from the report turn (e.g. `reasoning`, which exists in the real projected timeline) still change the tail seq/timestamp.
Fix direction: exclude report-turn trailing noise from the version tail, or exclude the whole turn after the report request from checkpoint inputs, and add a fixture with reasoning/compaction entries after the JSON reply.

### BUG-03 · Medium · `Hỏi agent` is enabled while a text question is pending

Severity: medium (spec and safety copy contradict behavior).

With a pending Vietnamese text question (badges `Đang nghỉ` + `Đang hỏi`) the `Hỏi agent` button was enabled and opened the report draft editor.
README states sending is disabled when the target "has a text question", and the editor helper repeats that promise.
`canSend` in `describe()` only excludes native questions/permissions, busy, closed and error states, so the hint branch for text questions is unreachable.
Effect: a user can spend a report turn instead of answering the pending question, and the panel's own safety copy is wrong.

### BUG-04 · Medium · Closed sessions look identical to idle sessions

Severity: medium (list-level misreading).

Closed sessions show the same `Đang nghỉ` badge as idle sessions, and `statusChange` collapses idle → closed into the generic `Có cập nhật mới`.
In the live list, closed sessions were indistinguishable from idle ones until opening the detail and seeing the disabled `Hỏi agent` hint.
Reply checks correctly use the original status, so this is a display-only defect, but it hides exactly the information the list exists to surface.

### BUG-05 · Medium · Agent markdown remote images are fetched by the client

Severity: medium (privacy / local-network probing).

A payload answer containing `![qc](http://127.0.0.1:8931/qc-pixel)` caused 8 real GET requests to that URL from the client while the content was displayed.
` <script>alert(2)</script>`, `[x](javascript:alert(1))` links and `<img onerror>` were neutralized (no script elements, no javascript: anchors, no alerts), so this is not XSS.
The residual issue is that any agent-controlled markdown image URL loads automatically — leaking client IP/UA/timing to an attacker-chosen server and allowing GET probes against localhost services from the desktop client.
Radar renders historical agent text through the same host `Markdown` component in `ReadingSection`, so merely expanding `Xem thêm` on an old session can trigger loads.

### BUG-06 · Low–Medium · Timeline polling scales per session with no batching

Severity: low–medium at current scale, growing linearly.

Every mounted session watcher refetches 40 timeline entries every 5s (active/permission) or 20s (all others, including closed sessions), plus activity-triggered refetches.
Daemon metrics in a 30s window showed `fetch_agent_timeline_request` at 15 (about 30/min) with only 4 sessions and the desktop app also connected.
Extrapolating the plugin's own cadence: 20 sessions produce roughly 70–240 timeline fetches per minute, each returning up to 40 projected entries.
No incident was observed at this scale (daemon event-loop p99 ≈ 12ms), and polling correctly stops when the panel is unmounted.

### BUG-07 · Low · US date format and raw host id in a Vietnamese UI

Severity: low (polish).

Timestamps render with the browser-default locale, e.g. `12/20/2026, 9:38:05 PM`, inside an otherwise Vietnamese panel.
The draft destination line shows the raw internal host id (`srv_3bqS1uocBkKl`) instead of the host label already used in the filters.

### BUG-08 · Low · Stale notice and stale failure text never clear

Severity: low (confusing affordances).

The success notice `Đã gửi phản hồi vào phiên.` stayed visible through report application and later state changes.
After a stopped/failed report, the failure line remained under the detail content even after new direct turns changed the session, until the next `Hỏi agent` overwrote it.

### BUG-09 · Low · Report correlation is brittle and unbounded

Severity: low (model-dependent robustness).

`parseReport` accepts only a reply that is entirely one exact JSON envelope — markdown fences or any prose prefix are rejected, so models that wrap JSON will always fail (Muse Ember 1.1 returned pure JSON in 4/4 live rounds).
Report fields have non-empty checks but no length caps, so a verbose agent can persist arbitrarily large reports into device settings.
There is no timeout for a pending report: if the agent stays busy or never replies, the session shows `Dừng chờ` indefinitely with no age or explanation (manual stop works, verified live).
`reportSaveAttempts` also means a settings save that fails once is not retried until the panel remounts, leaving the report pending with only the generic save-error line.

### BUG-10 · Low · Device settings retain full reports indefinitely

Severity: low (privacy on shared profiles).

The `reports` record stores the full report prompt and report text per session with no TTL or eviction; `seen` and `dismissed` records likewise grow without bound (`preferences.ts` schema).
Draft text and raw transcripts stay in memory only, which is good.
On a shared browser/desktop profile, one user's session summaries remain visible to the next user indefinitely.

### BUG-11 · Low · Small targets, truncated summaries, raw-markdown previews

Severity: low (UX/a11y polish).

Primary buttons are 30px tall and picker rows 34px (below the 44px touch guidance).
Card summaries are single-line, so long blocker/warning text is invisible without opening the detail.
Collapsed `ReadingSection` previews are plain-text slices of raw markdown, so backticks and list markers show literally (e.g. `` `src/` ``) until expanded.
The quota banner regex only matches English phrasing, and error sessions show both `Lỗi` and `Bị chặn` badges for one condition.

## Verified working live

Project filter, workspace filter, workspace-only filter, project-change workspace reset, and `Đang lọc` state all scope tabs/counts correctly.
Priority ordering and the integrated `Ưu tiên` recommendation (including report `nextStep`) placed the QC session first as expected.
Vietnamese question and unverified-work detection fired on the test session's real reply (badges `Đang hỏi`, `Cần xác minh`).
`Bỏ sót` dismissed a live warning and removed its badge/count for that version.
`Mới` first-visit listing and `Đánh dấu đã xem` checkpoint persistence worked (the BUG-02 false positive aside).
Detail sections, `Xem thêm`/`Thu gọn` markdown expansion, `Mở phiên` navigation to the correct session, and `Xem báo cáo gốc` all behaved.
Drafts persisted across tab switches and detail close/reopen, and a draft correctly locked with `Timeline đã có hoạt động mới` after an out-of-band message changed the session.
Confirmed sends reached only the intended session (report ×4, edited draft ×1) and the chat stayed usable.
`Dừng chờ` marked the pending report failed and a later valid JSON reply was correctly ignored.
Closed-session detail correctly disabled `Hỏi agent` with an explanatory hint and offered no reply action.
Report application surfaced `Cần quyết định`, `Việc còn lại`, `Bước đề xuất` and the `Làm rõ` action, and reports went stale correctly after new activity.
Plugin logs showed no errors, and the client code contains no `eval`, `innerHTML`, `fetch`, or permission-approval calls.

## Not covered / limits

Light-theme rendering was not checked (webview follows OS; dark theme verified by screenshot).
Native permission/provider-question handling was not exercised live because no session had a pending request; it is covered only by code reading and unit tests.
Multi-host scope separation could not be tested (single host connected).
Screenshots stopped painting after viewport resizes in this webview; sizing findings after that point come from DOM measurements instead of pixels.
The exact entry type that flips the BUG-02 checkpoint (reasoning vs compaction/plugin tail) was inferred from code plus the real timeline shape, not captured from the SDK projection directly.

## Fix status (2026-12-20, same day)

All eleven findings were fixed on `feat/radar` and re-verified live with a fresh disposable session (`Radar QC regression`, archived after testing).
BUG-01 was verified by screenshot and DOM measurement at 853px: badges now wrap and `Chi tiết` stays inside the 320px panel.
BUG-02 was verified end-to-end (mark seen → answer question → mark seen → `Hỏi agent`): the session no longer appears in `Mới` after a report-only turn.
Regression testing caught one flaw in the first BUG-02 fix — the report-segment removal also swallowed a following delegated `tool_call` turn — which was corrected (segment ends at the JSON reply or the next user/delegated turn) and covered by a new unit test before pushing.
BUG-03 was verified live: `Hỏi agent` is now disabled with the text-question hint while `Trả lời` remains available.
BUG-04 was verified live: closed sessions now show `Đã đóng`.
BUG-05 was verified live: expanding a goal containing an image URL renders alt text only and issued zero image requests (the test agent also refused to emit the payload itself).
BUG-06 is fixed in code (closed sessions are no longer polled) but was not re-measured under load.
BUG-07 was verified live (vi-VN timestamps, host label instead of raw host id).
BUG-08 is fixed in code (notice auto-dismisses after 6s; failure text has a dismiss button) but was not re-exercised live.
BUG-09 is fixed in code (fenced JSON accepted, 5000-char field caps, 10-minute pending timeout, save-retry on failure) and covered by unit tests; the fenced/timeout paths were not re-exercised live.
BUG-10 is fixed in code (settings records pruned to the newest 200 on save) and covered by unit tests.
BUG-11 is fixed in code (36–40px targets, two-line card summaries, markdown flattened in previews, Vietnamese quota patterns, no duplicate error/blocked badges).
`npm run typecheck` passes and `npm test` passes 33 tests (28 original, adapted where behavior intentionally changed, plus 5 new regression tests).
