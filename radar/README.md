# Radar V3

Radar is a native Paseo Explorer panel for monitoring existing agent sessions, including background agents.
It uses the authenticated Paseo SDK to read connected hosts, agent and workspace snapshots, and recent projected timeline entries.
Automatic monitoring requires no additional model calls or task registration.
Confirming a **Hỏi agent** request runs the selected agent and consumes model tokens.

## Features

- Every session shows its project and workspace with a color-coded status badge and icon.
  The five Vietnamese badges are Đang khởi tạo, Đang chạy, Đang nghỉ, Đã đóng and Lỗi.
  Closed sessions use Đã đóng so they stay distinguishable from idle at a glance.
  Questions, permissions, blockers and verification gaps appear as separate hints.
  Older checkpoints lack a native status and show a generic update until acknowledged again.
  Project and workspace pickers are grouped under the **Lọc** button and open independently; workspace filtering also works without a project filter. Selecting a project resets workspace to all. Both use Paseo keys and scope every tab and recommendation.
  The project picker lists projects with at least one non-bot workspace, even if the workspace has no sessions.
  The unfiltered session list includes all unarchived sessions except Paseo Bot sessions, regardless of activity.
  Radar excludes sessions with the paseo-bot label or a Paseo Bot workspace path before loading timelines.
  Project and workspace filters scope every tab, its counts, and the next action recommendation.
  The workspace picker lists only workspaces with sessions in the selected project.
  The filters use Paseo entity keys, so identically named projects or workspaces on different hosts remain distinct.

- **Smart Inbox (Cần bạn)** groups native questions and permissions, possible unanswered text questions, and blockers.
  A fresh agent update can identify a pending decision via the optional decisionNeeded question or flag a blocker.
  For structured questions, Radar previews the first question when available.
  Native permission and provider question requests open the correct session for handling in Paseo.
  Text replies can be drafted and confirmed in the panel while the current chat remains open.
- **Catch Me Up (Cập nhật mới)** lists available sessions within the selected filters whose state or observed timeline version differs from the last acknowledged version.
  Each entry shows its previous and current state and latest observed activity with a link to the session.
  A fresh update supplies the change summary for each affected session without counting the report itself as new activity.
  The first visit includes all loaded sessions.
  Press **Đánh dấu đã xem** to save the displayed versions in the current filter.
- **Session Memory (Tóm tắt phiên)** shows the latest user request or incoming agent message found in recent history, recent progress, and any observed question, blocker, or incomplete evidence.
  It is available for every listed session, including running and closed sessions.
  Use **Xem thêm** to read a long reply or report section in full with Markdown formatting and **Thu gọn** to return to the preview.
  Fresh agent updates supply goals, progress, remaining work and proposed next steps directly in the summary.
  **Xem báo cáo gốc** opens the source report, including older results that no longer influence priorities.
  A stale update falls back to the observed session history.
- **Smart Actions** prepare editable drafts for answering, continuing, verifying, and reviewing.
  Radar selects a draft for clarifying decisions, resolving blockers, verifying remaining work or reviewing a result.
  Drafts do not copy agent instructions or make a decision on the user's behalf. An edited draft stays in the panel while changing tabs or filters and can be canceled explicitly; it is never sent automatically.
  A separate confirmation sends the draft to its original host and session.
  If the timeline version, status, or pending permissions change, the user must review the new state before sending.
- **Work Radar (Bỏ sót)** presents possible missed work based on explicit verification gaps, remaining todos, or recorded errors.
  A fresh report's explicit `hasRemaining` flag can surface its reported omissions; Radar does not infer the flag from prose.
  Dismissing a warning suppresses the same session version in the warning list and recommendation.
- **Next Best Action** is integrated into the prioritized session row with its reason and primary action; there is no fixed footer.
  Pending decisions and blockers take priority over follow-up checks.
  Idle sessions with no remaining work, local warning or open question in the latest update are skipped.
- **Hỏi agent** opens an editable, explicitly confirmed report request for an individual session.
  It asks the original agent to summarize active user requests, changes and progress with evidence, remaining work, blockers, recent changes, and a reasoned next step.
  Radar does not execute instructions from the report or approve permissions.
  Sending is disabled when the target is busy, closed, has a text question or native question/permission, or cannot be read.
  Filters are opened from the single **Lọc** button beside Radar; project and workspace can be selected independently, including a workspace with no project filter. The four compact tabs stay on one row. Per-session drafts remain in memory while switching tabs, filters, or details; cancel and successful send remove only that session's draft. The editor and confirmation appear before long session content.

## Data and limits

Radar reads the latest 40 projected timeline entries for each session.
Only the mounted panel polls: active sessions and permission waits refresh every five seconds, while other sessions refresh every 20 seconds.
Closed sessions are read once and are not polled.
Agent status, permission attention, background work and idle activity changes trigger independent refreshes.
Disconnected hosts and failed reads cannot send replies.

Text question, blocker, verification-gap and completion detection is heuristic, using English and Vietnamese phrases and recorded todo/tool state.
An idle session has an unknown result unless the timeline contains an explicit completion report.
A completion report is the agent's own claim.
An agent report asks the original agent to summarize its full available session context, but remains an agent-provided claim.
Catch Me Up summarizes the latest observed state of each changed session, so intermediate events outside the current history window may be absent.

A confirmed reply re-reads the target timeline and uses Paseo's queue behavior.
The SDK does not provide an atomic compare-and-send operation, so a concurrent change after that re-read may still affect when the message runs.
Hỏi agent uses a unique request id and requires an exact JSON envelope (a fenced JSON block is also accepted), the original request in the same epoch, a complete response turn, and an idle non-busy target before caching one report per cross-host session key.
Report fields are capped at 5000 characters each.
If the session fails or closes, Radar stops waiting and shows the cause without sending another request.
A pending report that receives no complete reply within 10 minutes is marked failed automatically.
Reports become stale after a new timeline event, epoch change, or unavailable timeline.
The agent explicitly supplies blocker and remaining-work booleans; Radar does not infer these report signals from prose.
Report traffic does not replace user goals or count as new activity for the Catch Me Up checkpoint.
Remote markdown images in agent text are stripped before rendering, so viewing a session never loads agent-chosen URLs.
Radar never calls a permission approval API.
The last acknowledged versions and dismissed warning versions are saved using Paseo device settings, scoped by the cross-host session key.
Only the newest 200 records per settings collection (seen versions, dismissed warnings, reports) are kept.
Raw transcripts and draft text are kept in memory for the current panel.

## Prerequisites

- Paseo 0.22.1 or newer on the daemon and client.
  Check the daemon with `paseo daemon status --json`.
- Node.js 22 or newer and npm for local development and tests.
- Read `<daemon home>/config.json` and confirm the root field `pluginsEnabled` is `true`.
  If it is missing or false, request explicit human approval before enabling plugins.
  Plugins are trusted, unsandboxed code.
  After approval, enable the switch and use `paseo reload --json`.

## Install

Check `paseo plugin ls` before installation.
If `radar` is already installed from another directory, ask the human before replacing it.
After explicit human approval, run the following from this plugin directory.

```sh
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"
paseo plugin ls
```

Confirm `radar` reports `running` with no error.
Open a workspace, press Cmd+K on macOS or Ctrl+K on Windows/Linux, and select **Open Radar**.
Radar opens in the right Explorer on desktop and uses the compact overlay on small screens.
If the previous Radar sidebar selection persists, choose **Default view** under Settings → Sidebar.

## Update

Run the following after editing the source.

```sh
npm install
npm run typecheck
npm test
paseo plugin reload radar
paseo plugin ls
```

Keep the source directory in place.
Use plugin reload to apply changes because restarting the daemon interrupts running agents.

## Verify

Local tests cover status classification, permission detection, cross-host warning and seen-version scoping, recommendation ordering, report envelope correlation, report-traffic filtering, short and long goals, and bounded timeline reads.
The isolated component E2E harness uses the real Radar component with a simulated Paseo SDK to cover report send/receive, cache reuse, cancellation, warning dismissal, malformed replies, settings conflicts, and compact and wide layouts.
For live UI verification, use an isolated test daemon with disposable sessions; never send the report request to an unrelated live session.

- Select Radar and confirm that a newly created session appears without a reload.
- Verify priority order, background work, idle and completed groups, empty states, and desktop/compact scrolling in light and dark themes.
- Confirm that a native permission or question opens the correct session and is handled using Paseo's controls.
- Open a text reply draft from one session while viewing another.
  Confirm the draft sends only to the intended test session and preserves the current chat.
- Change a disposable session while a draft is open and confirm the stale reply is rejected.
- Open memory for all session states and confirm the three fields reflect observed history.
- Change a disposable session, open Catch Me Up, mark the displayed updates seen, and reopen the view to confirm the saved checkpoint.
- Dismiss a warning and verify that both its warning and recommendation disappear until the evidence version changes.

## Troubleshoot

- Missing command — confirm the plugin is running and open Command Center inside a workspace.
- Timeline unavailable — check the host connection and inspect `paseo plugin logs radar`.
- A reply rejected after a session change — review the session and prepare a new draft.
- Unable to save the checkpoint — use the retry control and mark the displayed updates seen again.

## Remove

After human approval, run `paseo plugin remove radar`.
Paseo retains the local source directory.
