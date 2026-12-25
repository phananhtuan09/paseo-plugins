# Radar V3

Radar is a native Paseo Explorer panel for monitoring existing agent sessions, including background agents, and for tracking the unfinished work agents leave behind.
Its client uses the authenticated Paseo SDK to read connected hosts, agent and workspace snapshots, and recent projected timeline entries.
Its daemon part gives every non-bot interactive session the `radar_open_items` agent tool and a short system-prompt instruction to record unfinished work with it.
Radar makes no model calls of its own; the instruction, the tool calls, and messages you send (including **Rà việc treo**) consume the target agent's tokens.

## Features

Radar shows every unarchived non-bot session in one compact list; reading a session happens in Paseo itself.
Radar excludes sessions with the paseo-bot label or a Paseo Bot workspace path before loading timelines.

### List

The header counts the sessions in **Cần bạn**, **Chờ xem** and **Đang chạy**, and how many running ones may be stuck.
A project dropdown narrows both tabs to one project; **Tất cả dự án** shows everything again, and each option shows its session count.

The **Phiên** tab groups sessions by what they need:

| Group | Sessions | Display |
| --- | --- | --- |
| **Cần bạn** | Native permission or question, error status, recorded error | Two lines with a colored reason (**Xin quyền**, **Đang hỏi**, **Lỗi**, **Bị chặn**) and message, oldest first, never cut |
| **Chờ xem** | Unread finished turn, unfinished todos or failed tools, a possible question or untested work, idle sessions with items waiting on you | One line, newest first, six before **Xem thêm** |
| **Đang chạy** | Running, starting, or background work | One line, or two with the reason for sessions that may be stuck; those come first and are never cut, then sessions with items waiting on you; three before **Xem thêm** |
| **Đang nghỉ** | Idle and closed | One line, folded by default |

- A bold title marks sessions that changed since you last looked, and seen ones are lighter; **Đánh dấu đã xem** acknowledges all of them in the selected project.
  The first visit marks all loaded sessions as changed.
- A green spinner marks a running session, and slower gray spokes mark one whose turn ended while work it started is still running ("Đang chạy nền").
- A still amber hourglass marks a running session that may be stuck ("Có thể kẹt"), with how long it has been silent and what it waits for, such as "14 phút chạy npm test".
  It appears after more than 3 minutes without activity while waiting for the model, 5 for a tool, and 10 for a shell command or a subagent, and goes away with the next activity.
  A shell command shows its time in gray under the title from 3 minutes on, while the session keeps the green spinner.
  A session that keeps producing activity is never marked, however long it runs; neither are sessions waiting for you or with only background work left.
- "Nháp" marks a session with an unsent message, and a crossed-out cloud marks one whose host or history cannot be read.

Sessions that agents coordinate form a tree in both tabs:

- A session an agent opened sits under the session that opened it, at any depth, joined by a solid line; Paseo records this link.
- A session that already existed sits under the session that messaged it last, joined by a dashed line and marked "nhận tin".
  When two sessions message each other, the one that wrote first stays on top.
- A branch sits in the group of its most urgent session, and each session appears once, so a group header counts branches while the summary at the top counts sessions.
- The number at the end of a row counts its child sessions and folds the branch; a folded branch shows "N cần bạn" when hidden sessions need you, otherwise "N có thể kẹt" when some may be stuck.
- A branch shows four child sessions before **Xem thêm**, and never cuts the ones that need you.

The **Theo dự án** tab groups the same sessions by project, projects that need you first, five sessions before **Xem thêm**.
Its rows end with the status of each session in words, such as "Xong" or "Cần kiểm tra", instead of the time; panels up to 380 px wide leave both out.
A branch belongs to the project of its top session, and a child from another project shows its project name; the project dropdown shows only that project's own sessions.
Projects with nothing to act on, look at or check for being stuck start folded, and the selected project of the dropdown always stays open.
Groups use Paseo project keys, so identically named projects on different hosts stay apart and show their host.

### Row actions

- **Tapping a session** opens it in Paseo and acknowledges it; native permission and question requests are answered there.
- **The list button** opens the session's open items in a popup.
  An amber "N chờ" counts items of kind **Chờ bạn chốt** or **Bị chặn** that you have not given back to the agent; a gray number counts other open items when none wait on you.
- **The message button** (**Nhắn**) opens an input under the row, with the agent's last reply above it; send with **Gửi** or Ctrl/Cmd+Enter.
  It is dimmed when the session cannot take a message (closed, starting, failed, waiting for a permission or an answer, or unreadable), and tapping it says why.
  A message to a running session is queued until its turn ends.
  Drafts stay in memory while the panel is open and are never sent automatically.
  If an idle session gets new activity while you answer it, sending is blocked until you confirm with **Đã xem, giữ nháp**; a message started while the session was working is only blocked when the session cannot take it.

Hovering a status icon names the status.
Statuses Radar only guesses from the agent's last message read "Có thể đang hỏi bạn", "Có thể chưa kiểm thử" or "Có thể đã xong" and stay muted.
Radar does not infer blockers from prose.

### Open items (việc treo)

Agents record unfinished work themselves with `radar_open_items`, so Radar never guesses it from text.
Each item has a kind (**Chưa làm**, **Bị chặn**, **Chưa kiểm chứng**, **Agent đề xuất**, **Chờ bạn chốt**), a one-line title, and an optional detail the agent writes in full.

- Filters split the items into **Cần bạn** (waiting for your decision or blocked), **Chưa kiểm**, **Chưa làm**, **Đề xuất**, **Đã giao** and **Đã đóng**; empty ones are hidden.
- Tapping an item shows its full title and detail.
- Checkboxes, or **Chọn cả N việc**, select items across filters; the bar at the bottom of the popup then offers **Đóng N** and **Giao N việc**.
- **Giao** writes the selected items as lines in a message, which you edit and send in the popup; sending marks them "Đã giao lúc HH:MM".
  While that message is being written, selecting or clearing an item adds or removes its line and keeps your other edits.
- **Đóng** only removes the item from the open list and sends nothing to the agent.
  Items the agent completes close themselves.
- **Rà việc treo** sends a marked prompt asking the agent to review the whole session and record items with `scan: true`, listing the items you closed so they are not added again.
  Use it for sessions opened before Radar was installed or when the list looks incomplete; it shows waiting, done and failed states.
  Radar ignores its own scan turns and tool calls when reading session progress.

Animations stop when the system's reduce-motion setting is on.

## Data and limits

Radar reads the latest 40 projected timeline entries for each session.
Messages between sessions are found only inside that window, so a messaged session can appear on its own after the panel is reopened; while the panel stays open Radar remembers the senders it has seen.
Subagents that run inside one session are not sessions and are not shown.
Only the mounted panel polls: active sessions and permission waits refresh every five seconds, while other sessions refresh every 20 seconds.
Closed sessions are read once and are not polled.
Agent status, permission attention, background work and idle activity changes trigger independent refreshes.
Disconnected hosts and failed reads cannot send replies.

Text question, verification-gap and completion detection is heuristic, using English and Vietnamese phrases, and is shown only as a muted hint; blockers come only from Paseo error status or recorded errors.
"Có thể kẹt" is a hint from silence alone: a long build looks the same as a hung one, and an agent repeating the same failing step is not detected because it stays active.
Its limits come from a month of local Claude sessions, so other providers may need different ones, and a remote host whose clock is off shifts the count.
An idle session has an unknown result unless Paseo marks the turn finished.
The bold title reflects the latest observed state of each changed session, so intermediate events outside the current history window may be absent.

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

Local tests cover open-item recording, closing, deduplication, scan state and metadata round trips, filtering of Radar's own scan traffic, status classification, permission detection, Paseo-confirmed versus guessed states, cross-host seen-version scoping, session grouping and ordering, message queuing, coordination trees, short and long goals, project grouping, bot exclusion, and bounded timeline reads.
For live UI verification, use an isolated test daemon with disposable sessions.

- Select Radar and confirm that a newly created session appears without a reload.
- Switch between **Phiên** and **Theo dự án**, switch the project dropdown between one project and **Tất cả dự án**, and fold and unfold groups.
- Verify the four groups, **Xem thêm**, empty states, and 320 px, desktop and compact widths in light and dark themes.
- Ask a disposable session to open another session and to message an existing one, then confirm both appear under it, and fold the branch.
- Tap a session, including one waiting for a native permission or question, and confirm the correct session opens in Paseo.
- Press **Nhắn**, type a reply, close the input, answer another session, and return.
  Confirm the draft is kept ("Nháp") and sends only to the intended test session.
- Send a message to a running disposable session and confirm it runs after the current turn.
- Change a disposable session while a draft is open and confirm sending waits for **Đã xem, giữ nháp**.
- Change a disposable session, confirm its title turns bold, open it, and reload the panel to confirm the saved checkpoint.
- Ask a disposable session to record items with `radar_open_items`, then confirm they appear under their filters and that decisions and blockers count as "N chờ" on its row.
- Select two items under different filters, press **Giao 2 việc**, send, and confirm both show "Đã giao"; close one with **Đóng** and confirm the agent receives nothing.
- Press **Rà việc treo** on an idle disposable session and confirm the waiting state, the result line, and that closed items are not added again.

## Troubleshoot

- Missing command — confirm the plugin is running and open Command Center inside a workspace.
- Timeline unavailable — check the host connection and inspect `paseo plugin logs radar`.
- A reply rejected after a session change — review the session and prepare a new draft.
- Unable to save the checkpoint — use the retry control and mark the displayed updates seen again.

## Remove

After human approval, run `paseo plugin remove radar`.
Paseo retains the local source directory.
