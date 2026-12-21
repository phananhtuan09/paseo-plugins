# Radar V3

Radar is a native Paseo Explorer panel for monitoring existing agent sessions, including background agents.
It uses the authenticated Paseo SDK to read connected hosts, agent and workspace snapshots, and recent projected timeline entries.
Radar makes no model calls of its own and needs no task registration; only a message you send consumes the target agent's tokens.

## Features

Radar shows every unarchived non-bot session in one panel.
The header summarizes how many sessions need you, how many are running, and the total.
A project dropdown beside the title narrows every section to one project; **Tất cả dự án** shows everything again, and each option shows its session count.
Radar excludes sessions with the paseo-bot label or a Paseo Bot workspace path before loading timelines.

- **Cần bạn** sits on top: the recommended session first (marked **Nên làm tiếp**), then native questions and permissions, possible unanswered text questions, blockers, and sessions with something to check (verification gaps, unfinished todos, failed tools, recorded errors).
  The oldest pending request is recommended before follow-up checks and running work.
- **Theo dự án** lists every session grouped by project, newest activity first, with projects that need you first.
  Each project can be folded unless it is the selected filter; a warning icon and an update dot show what is inside.
  Groups use Paseo project keys, so identically named projects on different hosts stay apart and show their host.
  Sessions there take one compact line and expand in place when tapped.
- **Cards** show the title, relative time, project and workspace, and one line saying what needs attention.
  Only states that Paseo confirms stand out, with emphasis by priority:
  - Urgent, the agent waits on you: **Chờ bạn cấp quyền** and **Đang hỏi bạn** (Paseo's own requests, amber), **Lỗi** and **Bị chặn** (Paseo error status or a recorded error, red). These get a 2px border, a filled card, a bordered pill and a pulsing icon.
  - Active: **Đang chạy** and **Đang khởi tạo** (green) get a medium tint and a spinning icon.
  - Review when free: **Cần kiểm tra** (unfinished todos or failed tools) and **Xong · chờ bạn xem** (Paseo's unread finished turn) get a faint border and a light pill.
  - Guesses from the agent's last message never stand out: a trailing question shows as a muted "Có thể đang hỏi bạn" hint, a "not tested/verified" phrase as "Có thể chưa kiểm thử", and a completion phrase as "Có thể đã xong". Radar does not infer blockers from prose.
  - Idle and closed sessions show their Vietnamese status (Đang nghỉ, Đã đóng) in muted text with a neutral border so cards stay separated on dark themes.
  Animations stop when the system's reduce-motion setting is on.
- **Actions**: every card has **Mở phiên** (primary), which opens the session in Paseo, and **Nhắn** (secondary) when the session can take a message, which expands the card with the chat input focused.
  Native permission and question requests are answered in the opened Paseo session.
- **Inline details** show the full attention text, the chat input, **Mở phiên** and **Gửi**; progress and the original requests stay folded under **Ngữ cảnh**.
- **Chat**: type a message and press **Gửi** or Ctrl/Cmd+Enter.
  Drafts stay in memory while other cards are opened and are never sent automatically.
  If the session gets new activity, sending is blocked until the user confirms with **Đã xem, giữ nháp** after reviewing the updated details.
- **Catch-up**: a dot marks sessions whose state or observed timeline version changed since last acknowledged, and a line such as "Đang chạy → Đang nghỉ" shows a status change.
  Opening a card or its session acknowledges it, and **Đánh dấu đã xem** acknowledges every changed session in the selected project.
  The first visit marks all loaded sessions as changed.

## Data and limits

Radar reads the latest 40 projected timeline entries for each session.
Only the mounted panel polls: active sessions and permission waits refresh every five seconds, while other sessions refresh every 20 seconds.
Closed sessions are read once and are not polled.
Agent status, permission attention, background work and idle activity changes trigger independent refreshes.
Disconnected hosts and failed reads cannot send replies.

Text question, verification-gap and completion detection is heuristic, using English and Vietnamese phrases, and is shown only as a muted hint; blockers come only from Paseo error status or recorded errors.
An idle session has an unknown result unless Paseo marks the turn finished.
The catch-up dot reflects the latest observed state of each changed session, so intermediate events outside the current history window may be absent.

Sending re-reads the target timeline and uses Paseo's queue behavior.
The SDK does not provide an atomic compare-and-send operation, so a concurrent change after that re-read may still affect when the message runs.
Remote markdown images in agent text are stripped before rendering, so viewing a session never loads agent-chosen URLs.
Radar never calls a permission approval API.
The last acknowledged versions are saved using Paseo device settings, scoped by the cross-host session key.
Only the newest 200 seen records are kept; keys left by older Radar versions are dropped on the next save.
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

Local tests cover status classification, permission detection, Paseo-confirmed versus guessed states, cross-host seen-version scoping, recommendation ordering, short and long goals, project grouping, bot exclusion, and bounded timeline reads.
For live UI verification, use an isolated test daemon with disposable sessions.

- Select Radar and confirm that a newly created session appears without a reload.
- Switch the project dropdown between one project and **Tất cả dự án**, and fold and unfold project groups.
- Verify the urgent, active, review and quiet card styles, empty states, and desktop/compact scrolling in light and dark themes.
- Confirm that a native permission or question opens the correct session with **Mở phiên** and is handled using Paseo's controls.
- Press **Nhắn**, type a reply, open another card, and return.
  Confirm the draft is kept, sends only to the intended test session, and preserves the current chat.
- Change a disposable session while a draft is open and confirm sending waits for **Đã xem, giữ nháp**.
- Change a disposable session, confirm its card shows the update dot and status-change line, open it, and reload the panel to confirm the saved checkpoint.

## Troubleshoot

- Missing command — confirm the plugin is running and open Command Center inside a workspace.
- Timeline unavailable — check the host connection and inspect `paseo plugin logs radar`.
- A reply rejected after a session change — review the session and prepare a new draft.
- Unable to save the checkpoint — use the retry control and mark the displayed updates seen again.

## Remove

After human approval, run `paseo plugin remove radar`.
Paseo retains the local source directory.
