# Radar V3

Radar is a native Paseo Explorer panel for monitoring existing agent sessions, including background agents, and for tracking the unfinished work agents leave behind.
Its client uses the authenticated Paseo SDK to read connected hosts, agent and workspace snapshots, and recent projected timeline entries.
Its daemon part gives every non-bot interactive session the `radar_open_items` agent tool and a short system-prompt instruction to record unfinished work with it.
Radar makes no model calls of its own; the instruction, the tool calls, and messages you send (including **Rà việc treo**) consume the target agent's tokens.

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
- **Việc còn treo** (open items): agents record unfinished work themselves with `radar_open_items`, so Radar never guesses it from text.
  Each item has a kind (**Chưa làm**, **Bị chặn**, **Chưa kiểm chứng**, **Agent đề xuất**, **Chờ bạn chốt**), a one-line title, and an optional detail the agent writes in full.
  - Cards in **Cần bạn** show up to two items and "+ N việc khác"; compact rows show the count; the header adds the total.
  - A **Việc còn treo** section between **Cần bạn** and **Theo dự án** gathers every session's items, newest first, for a review pass.
  - Opening a card lists every item with **Chi tiết**, **Giao** and **Đóng**.
    **Giao** adds the item as a line in the chat draft (press again on **Đã chọn** to remove it); **Giao tất cả** picks every item not yet given; sending marks the items "Đã giao lúc HH:MM".
    **Đóng** only removes the item from the list and sends nothing to the agent.
    Items the agent completes close themselves; closed items stay under "N việc đã đóng".
  - **Rà việc treo** sends a marked prompt asking the agent to review the whole session and record items with `scan: true`, listing the items you closed so they are not added again.
    Use it for sessions opened before Radar was installed or when the list looks incomplete; it shows waiting, done and failed states.
    Radar ignores its own scan turns and tool calls when reading session progress.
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
Open items are saved in each agent's metadata under `radar.openItems` (at most 50 open and 30 closed items), so every client sees the same list.
The tool and the instruction reach only sessions opened or reopened after the plugin loads, on hosts running Radar, with providers that accept plugin tools; installing or reloading Radar makes open sessions reopen before their next idle prompt without interrupting a running turn.
In a session that asks before every tool call, each `radar_open_items` call asks for permission.
Whether an agent records every unfinished item depends on the agent following the instruction; **Rà việc treo** is the manual fallback.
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

Local tests cover open-item recording, closing, deduplication, scan state and metadata round trips, filtering of Radar's own scan traffic, status classification, permission detection, Paseo-confirmed versus guessed states, cross-host seen-version scoping, recommendation ordering, short and long goals, project grouping, bot exclusion, and bounded timeline reads.
For live UI verification, use an isolated test daemon with disposable sessions.

- Select Radar and confirm that a newly created session appears without a reload.
- Switch the project dropdown between one project and **Tất cả dự án**, and fold and unfold project groups.
- Verify the urgent, active, review and quiet card styles, empty states, and desktop/compact scrolling in light and dark themes.
- Confirm that a native permission or question opens the correct session with **Mở phiên** and is handled using Paseo's controls.
- Press **Nhắn**, type a reply, open another card, and return.
  Confirm the draft is kept, sends only to the intended test session, and preserves the current chat.
- Change a disposable session while a draft is open and confirm sending waits for **Đã xem, giữ nháp**.
- Change a disposable session, confirm its card shows the update dot and status-change line, open it, and reload the panel to confirm the saved checkpoint.
- Ask a disposable session to record items with `radar_open_items`, then confirm they appear on its card, in the **Việc còn treo** section and as a count on its compact row.
- Pick two items with **Giao**, send, and confirm both show "Đã giao"; close one with **Đóng** and confirm the agent receives nothing.
- Press **Rà việc treo** on an idle disposable session and confirm the waiting state, the result line, and that closed items are not added again.

## Troubleshoot

- Missing command — confirm the plugin is running and open Command Center inside a workspace.
- Timeline unavailable — check the host connection and inspect `paseo plugin logs radar`.
- A reply rejected after a session change — review the session and prepare a new draft.
- Unable to save the checkpoint — use the retry control and mark the displayed updates seen again.

## Remove

After human approval, run `paseo plugin remove radar`.
Paseo retains the local source directory.
