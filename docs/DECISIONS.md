# Decisions

Accepted product and domain rules, recurring technical conventions, and architecture, security, compatibility, or operational decisions that future work must respect.
Read the entries relevant to the change before altering behavior they may cover.

## How to record

- Record only what a human accepted: lasting behavior, a convention, or a decision stated in the conversation, or an answer to a decision question. Do not record routine implementation choices or anything merely inferred from code, tests, or history.
- Add one `##` entry per decision under Entries, newest first, in the format below. Keep it short; link a PR, proposal, or file for long rationale.
- Update the entry that owns a topic instead of adding a competing one.
- When a decision changes, edit its entry in place and update `Date` and `Source`. When it no longer applies, delete the entry. Git history keeps earlier versions.
- For a product or domain rule, write externally observable behavior from the consumer's perspective, with boundaries and failure behavior when they matter. For a technical convention, state when it applies and when it does not.
- Do not invent rules, rationale, or sources. When no accepting request can be found, write `Source: Unknown: no accepting request in repository history.` Use MUST, SHOULD, and MAY only for intentional strength.

```md
## <Short title>

Date: YYYY-MM-DD · Status: Active | Experimental
Source: Human request, YYYY-MM-DD: <one-line summary>

- Decision: <what was accepted; one rule per bullet when there are several>
- Why: <the reason, in one or two sentences>
- Constraints: <what future work must keep; omit when none>
```

## Entries

## Radar V3 monitors existing Paseo sessions

Date: 2026-12-20 · Status: Active
Source: Human request, 2026-12-20: implement Radar V3 and open it separately on the right while retaining the existing Paseo sidebar. Follow-up feedback requests visible project and workspace context, filters for both, and status badges with icons and colors.

- Decision: Open Radar in a separate panel alongside the chat so workspace navigation stays available.
- Decision: Radar automatically surfaces existing sessions, including background work, prioritizes questions, permission requests and blockers, and keeps idle sessions with uncertain outcomes separate from agent completion reports.
- Decision: Exclude Paseo Bot sessions and projects from Radar.
  List projects with at least one non-bot workspace and show all other unarchived sessions regardless of activity.
- Decision: Show each session’s project and workspace, allow narrowing by both (since 2026-12-21: a project-grouped list with a project dropdown), and display the Paseo agent status in Vietnamese.
  Group idle and closed under Đang nghỉ for display only.
  Follow-up (2026-12-20, PR #14 QC): closed sessions show a distinct `Đã đóng` badge instead, because grouping made closed sessions indistinguishable from idle ones in the list.
  Show questions, pending permissions, blockers and verification gaps as separate badges.
  Follow-up (Human request, 2026-12-21): cards show only decision-relevant information, so the separate badges become one labeled attention line naming the most urgent kind, followed by the agent's proposed next step and one contextual primary action; secondary context is folded.
  Follow-up (Human request, 2026-12-21, after the spec check): cards no longer carry a proposed next step or contextual actions; every card has only **Mở phiên** (primary, opens the session) and **Nhắn** (secondary, inline quick chat when the session accepts messages).
  Follow-up (Human request, 2026-12-21): only states confirmed by Paseo (status, native questions and permissions, recorded errors, unread finished turns, todos and tool failures) get prominent color and animation (since the report removal on 2026-12-21, Paseo alone confirms states); guesses from the agent's prose appear only as muted "Có thể…" hints, and blockers are no longer inferred from prose.
- Decision: Catch Me Up remembers acknowledged session versions, Session Memory presents observed goals and progress, and Work Radar and Next Best Action use available evidence and respect warning dismissal for each session version.
  Follow-up (Human request, 2026-12-21, after the spec check): warning dismissal (**Bỏ qua**) and prepared reply or action drafts (Smart Actions) are removed; warnings clear only when the evidence changes.
  Changed cards show the status change, such as "Đang chạy → Đang nghỉ", next to the update dot.
- Decision: The user explicitly confirms session-specific reply and action drafts, with a fresh session check before sending. Native permission and provider question requests use Paseo's own controls.
  Follow-up (Human request, 2026-12-21, after a UX critique): pressing **Gửi** in the inline composer is the explicit confirmation; the separate confirm step is removed, and the fresh session check before sending stays.
- Decision (Human request, 2026-12-24, approving `docs/mockups/radar/index.html`): Radar has two layers, a compact list and a session detail that replaces it, instead of cards that expand in place.
  The list has two tabs, **Phiên** and **Theo dự án**, and a project dropdown with **Tất cả dự án**, with no text search; the view starts with all projects.
- Decision (same request): The list shows every status in four groups: **Cần bạn** (the agent is stopped until the user acts), **Chờ xem** (stopped, look when free), **Đang chạy** and **Đang nghỉ** (folded).
  Only **Cần bạn** rows take two lines; guesses appear in words only in the detail.
  **Cần bạn** lists the oldest request first, which replaces the separate **Nên làm tiếp** recommendation.
  Changed sessions are marked (by a bold title since 2026-12-25), and opening a session acknowledges it.
- Decision (Human request, 2026-12-25, approving `docs/mockups/radar/thao-tac-danh-sach.html`): Radar is only the list; this replaces the session detail and everything shown only there (last message, context, status change, messages between sessions).
  Tapping a session opens it in Paseo, **Nhắn** opens the input under the row, and open items open in a popup.
  Messages and handed-over items may be sent to a session that is running or has background work; Paseo queues them until the turn ends.
- Decision (Human request, 2026-12-25, approving option A in `docs/mockups/radar/chay-nen.html`): A session whose turn ended while its background work still runs has its own animated icon, slow gray spokes, less prominent than the green spinner of a running session.
- Decision (Human request, 2026-12-25, approving `docs/mockups/radar/co-the-ket.html`): A running session that has been silent too long shows "Có thể kẹt" with a still amber hourglass and the reason, and leads **Đang chạy** without moving to **Cần bạn**.
  The limits are more than 3 minutes waiting for the model, 5 for a tool, and 10 for a shell command or a subagent; total running time never counts.
  A shell command shows its time in gray from 3 minutes on, because builds and tests often take minutes and an early warning would be wrong several times a day (limits lowered on the same day at the human's request).
  Sessions waiting for the user or with only background work left are never marked, and Radar takes no action on a stuck session.
- Decision (Human request, 2026-12-25, approving the proposals in `docs/mockups/radar/trang-thai.html`): Changed sessions show only a bold title and seen ones a lighter title, which replaces the green dot; rows in **Theo dự án** name each session's own status instead of the shared "Chờ xem".
- Decision (Human request, 2026-12-24, approving `docs/mockups/radar/cay-dieu-phoi.html`): Sessions that agents coordinate show as a tree in the list and in the detail.
  A session sits under the one that opened it (solid line); a session that already existed sits under the one that messaged it last (dashed line, "nhận tin").
  A branch sits in the group of its most urgent session, and each session appears once.
  Links come only from Paseo's own records, never from the text.
- Why: Reduce the time and tokens spent supervising parallel agents while preserving direct conversations with each agent.
- Constraints: No manual task registration, supervisor, automatic dispatch, separate web dashboard, continuous LLM calls, or fabricated progress.

## Chief contracts match criteria by number

Date: 2026-12-07 · Status: Active
Source: Human request, 2026-12-07: the owner approved replacing fuzzy criterion-text matching for contract auto-approval with 1-based criterion numbers.

- Decision: The task brief numbers its done criteria, and each `task_contract` entry references one of those numbers (1-based) with at least one non-empty check. The criterion text is optional and approval ignores it. A number outside the task's criteria is rejected with a clear tool error, and auto-approval requires every task criterion number to have a check plus the existing plan, no-risky-action, and risk rules.
- Why: Fuzzy text matching is fragile across models and rejected a correct contract when a criterion was reworded.
- Constraints: Contracts stored in the old text shape still load and display their text; contract display resolves criterion text from the number.

## Chief low-risk warnings use medium verification

Date: 2026-12-07 · Status: Active
Source: Human request, 2026-12-07: the owner approved replacing the blocked path for low-risk reports with plugin warnings with the existing medium verification flow.

- Decision: A low-risk task report with plugin warnings is verified by a fresh chat of the worker bot rerunning the contract's checks, the existing medium path, with the warnings in the verification brief; the task completes if verification passes and follows the existing failed-verification path otherwise. A low-risk report with clean signals is still trusted and completes directly. The effective tier is recorded as `medium`.
- Why: The previous blocked path woke Chief with no tool to clear the warning and kept the bot occupied, so the bot's queue stalled.
- Constraints: Reuse the medium flow; no new Chief tool. Details are in `docs/plans/active/paseo-bot-chief.md`.

## Chief E2E CH-06 is non-blocking

Date: 2026-12-07 · Status: Active
Source: Human request, 2026-12-07: the owner accepted that CH-06 is not release-blocking for PR #12 because its remaining failure is Haiku model compliance, not a plugin defect.

- Decision: CH-06 (the needs-answer round trip through Chief) stays in the Chief E2E plan as a tracked non-blocking case. Its remaining failure — asking before assigning, no options or recommendation, and not saving the owner's answer to memory during that turn — is model compliance on Haiku, not a code defect, so Chief's prompt and code do not change for it.
- Why: The plugin behavior in that path is verified (input-required state, Chief notification, answer routed to the same worker chat, completion); only the model's handling of the answer turn is short.
- Constraints: The Chief E2E release-blocking set excludes CH-06: 7 release-blocking cases, all PASS, with CH-06 reported separately as a non-blocking FAIL.

## Paseo Bot Chief

Date: 2026-12-07 · Status: Active
Source: Human request, 2026-12-06: research and Grill rounds settling a built-in Chief bot that leads the other bots in `paseo-bot`; the owner answered every decision question and accepted the proposed Soul, task card, and service-card bootstrap; then, after the HTML mockup, dropped the command allowlist and the separate Delegation settings tab. Human follow-up decisions, 2026-12-06 on PR #12: accept the Tasks panel as an Explorer tab with the three groups always shown, enforce the service card in code, and reword the one-task-per-bot case to allow a completion wake. Human request, 2026-12-07 after a live Chief run: stop raising the tier for "Not verified", stop counting harness-blocked tool calls, give Chief `bot_routine_runs`, give bots a tool to wait for a routine run, and let the owner delete finished tasks through Chief and the Tasks panel, archiving the task's chats.

- Decision: The plugin always provides one Chief bot that cannot be deleted or archived; the user can edit its Soul and model and restore the defaults. It is created with the first ready provider's default model and Auto approval when available, is listed first with a "Chief" label, and is not auto-pinned.
- Decision: Chief only coordinates and answers simple questions; specialist work always goes to other bots. Only Chief assigns tasks, to any bot; bots do not assign tasks to each other. Chats the user opens directly with a bot are not tasks.
- Decision: Chief may edit other bots' Soul, memory, skills, and routines, and read their routine runs with each run's chat id, tells the user exactly what it changed in another bot's Soul, and every change is audit-logged; Chief cannot change another bot's model or approval mode.
- Decision: Chief delegates outcomes (goal, why, done criteria from the user's view, risk level); the receiving bot declares a contract (plan, scope, at least one check per criterion) before working. The plugin approves a contract that covers every criterion with no risky action and wakes Chief otherwise. Chief sets the risk level; a worker may raise it but not lower it. Each bot runs one task at a time and later tasks queue.
- Decision: Each bot has a service card (capabilities, needed inputs, required checks, working repos or folders) kept as `memory/service-card.md` in the bot's memory, maintained by the bot and edited by the user through the existing Memory tab, with no separate settings tab; a bot without one still takes tasks and drafts its card on its first task, listing only checks it ran successfully. A task report is rejected with a tool error until the card exists and is not empty, so the task stays `working` and Chief is not woken; the plugin records the card in the bot's first accepted report.
- Decision: Task states are queued, working, input-required, blocked, failed, stalled, completed, and canceled. Workers report in a fixed structure with evidence per criterion and ask Chief first; Chief asks the user only what it cannot decide. The plugin wakes Chief, in the chat that assigned the task, only on input-required, blocked, failed, stalled, completed, or a rejected contract, batching events within 2 minutes. A task is stalled when its agent errors, closes, or shows no activity for 30 minutes. Chief reopens a task at most twice, then asks the user. The user gets notifications only from Chief, and cancels a task by telling Chief.
- Decision: Verification follows risk: low trusts the report when plugin signals are clean; medium has a fresh chat of the worker rerun the contract's checks under the bot's approval mode, and the plugin never runs commands itself; high adds a fresh-context review by the same bot. A non-empty "Not verified" does not raise the tier; it reaches Chief with the completion and Chief decides whether to reopen. A tool call the agent harness refused before running it is not a failed-tool signal. Chief reads a worker's transcript only for failed, blocked, stalled, or flagged tasks.
- Decision: The owner deletes a completed or canceled task by telling Chief (`task_archive`) or with a confirmed Delete button on the task's card in the Tasks panel. The task disappears from the panel, the pill and `task_list` but stays in the ledger file, and its worker, verify and review chats are archived; an active task must be canceled first.
- Decision: Chief's chat shows only Chief's replies. Each task is a card, updated in place, in a Tasks panel beside Chief's chat, opened from a Tasks header button or a task-summary pill above the composer, and a task id in a reply opens the panel at that task; on a phone the panel covers the chat. The panel opens as an Explorer tab (`Files / Changes / Tasks`), which is accepted, and nothing is added to the sidebar. It always shows the Needs attention, Active and Done groups, with an empty line for a group that has no tasks. In the bot list Chief stands out with a tinted card, a crown avatar, a solid "Lead" badge, and a live task summary. A worker's task chat appears in the bot list like any other chat, titled `<task id> · <goal>`, and shows no task card of its own.
- Why: The owner wants one lead bot that runs the other bots without re-reading their work and without wasting tokens, so the plugin does deterministic bookkeeping and the model only makes judgment calls.
- Constraints: The full spec, default Soul, card layout, and research sources are in `docs/plans/active/paseo-bot-chief.md`.

## Paseo Bot v1 scope

Date: 2026-12-03 · Status: Active
Source: Human request, 2026-12-03: Grill rounds settling the feature spec of a new `paseo-bot` plugin modeled on oliexe/paseo-bots, then acceptance of the proposed self-verifying work protocol for phase 1; human requests, 2026-12-05: revise the work protocol so it does not conflict with the owner's global agent instructions, make bots route recurring work to Routines and supervise agents they start, let bots create and manage their own routines without asking the user to enter settings, and let bots manage their own memory, skills, and routines but not their Soul, model, or approval mode, have bots split memory into topic files instead of losing what is past the load limit, log bot runs for debugging and audit with a way for bots to report plugin bugs, stop bots from calling another model from scripts to work around their own model, show bots and their chat status in the sidebar with notifications when a bot chat finishes or needs the user, and have bots script repeated deterministic work in every task instead of redoing it with the model; human request, 2026-12-06: after a behavior eval, let bots carry out deletions and sends the user asked for without confirming again, allow routine intervals down to 1 minute, and fix the other bot behavior gaps the eval found.

- Decision: `paseo-bot` is a slim personal-bot plugin requiring Paseo 0.18 or later; v1 covers bots, memory, per-bot skills, routines, and avatars, and runs bots only on the host where it is installed.
- Decision: A "Bots" sidebar entry lists bots and their threads; a chat is a real Paseo agent opened in Paseo's own agent view, in a hidden per-bot working directory that all of that bot's chats share.
- Decision: Each bot keeps a `MEMORY.md` it updates itself, the user can edit it with conflict detection, and new chats load at most 200 lines or 24 KB of it.
- Decision: `MEMORY.md` keeps user facts, preferences, rules, short lessons, and a "Topic files" index; subject details go to `memory/<topic>.md` files listed there with when to read them, and the bot reads matching topic files before working on that subject. When `MEMORY.md` is over the load limit, a new chat is told to reorganize it into topic files before answering.
- Decision: The plugin owns one shared work protocol loaded into every bot chat and shown read-only in bot settings: define done before working and say it only for multi-step or non-obvious tasks, verify with real evidence and never weaken tests or criteria to pass, decide anything it can find out or reasonably decide and state the assumption, ask in one batch only for decisions only the user can make, undiscoverable information, or irreversible or outward-facing actions the user did not ask for (an action the user asked for is done without confirming again and reported exactly), keep the user's own content as written, stop after 3 failed fix hypotheses with a failure report, end tasks that acted with Result, How it was verified, and Not verified / risks (one line each for small tasks, risks omitted when none), answer plain questions directly, give no subagent instruction, never create Paseo schedules or heartbeats but manage the bot's own routines with its routine tools and run a new routine once to check it unless that run is irreversible or outward-facing, waiting for that run to finish with the `routine_wait` tool, not a shell sleep, and reading its output before reporting, and wait for any agent or session it starts, check its status and real output, and fix or report errors before reporting done.
- Decision: New bots default to the provider's Auto approval mode when it exists; memory records only what the user stated or what was verified, and a lasting preference or rule the user states is saved in the same turn, plus a "Lessons" section for verified fixes; a routine run that must ask stops and shows "Needs answer" in run history.
- Decision: Per-bot skills are written in the UI or copied from skills on the machine, and are added on top of the provider's global skills; a procedure the user tells the bot to follow next time is saved as a skill, not in memory.
- Decision: Every bot chat gets agent tools to list, save, pause, delete, run now, and read runs of that bot's routines, and to list, read, save, and delete that bot's skills; routines always run with the bot's model.
- Decision: A bot changes its own memory, skills, and routines without asking; its name, Soul, model, approval mode, and the work protocol stay user-owned in bot settings, except that the Chief bot may edit other bots' Soul (see "Paseo Bot Chief"). A bot does not call another LLM or agent CLI from scripts or routines for work it can do itself, and asks the user to change its model when a task needs a different one.
- Decision: In every task, a bot turns deterministic steps that will likely run again into tested scripts in `scripts/` on its own, reuses existing scripts, records them in memory, keeps only judgment work for the model, and writes no scripts for one-off work; routine prompts run the script and do only the judgment part.
- Decision: The plugin keeps a local audit log in `<daemon home>/paseo-bot/logs/<day>.jsonl` for 30 days covering chats, routine runs and status changes, bot tool calls, app changes, and errors with stacks, without memory or skill contents. Unexpected tool errors reach the bot as `paseo-bot plugin error <id>`; the bot must not work around them by editing plugin files and files them with `report_plugin_bug` into `<daemon home>/paseo-bot/bug-reports.md`, never to an outside service.
- Decision: The sidebar shows the "Bots" entry with one icon-only status for all bots, and only pinned bots get their own collapsible rows with an icon-only status; pressing a pinned bot expands its 5 newest chats with status icons, pressing a chat opens it, and a "N more bots" row opens the full list. Bots are pinned from the bot list. The plugin sends a Paseo notification, which opens the chat, when a bot chat finishes a turn, fails, or waits for approval.
- Decision: Routines run on cron with an IANA time zone, a 1–1440 minute interval, or once; each run is a new chat, and a run is skipped while the previous one is still working or waiting for permission.
- Decision: Archiving a bot pauses its routines; deleting requires archiving first and removes the bot's memory, skills, routines, and avatar but keeps past chats in Paseo.
- Decision: A shared Skills/MCP library, `/learn`, reviewed skill proposals, periodic memory cleanup, delegating long coding work to project agents, webhooks, daily logs, memory undo, and bot import/export are deferred to phase 2; Composio connected apps and a custom chat UI are out of scope.
- Why: The owner wants a smaller bot plugin shaped to their own habits rather than the full oliexe/paseo-bots feature set, with no external services.
- Constraints: The full feature list and phase 2 list are in `docs/plans/active/paseo-bot.md`.

## Running step display in agent-activity

Date: 2026-11-08 · Status: Active
Source: Human request, 2026-11-08: Grill rounds on the running-step display of `agent-activity`, and the follow-up answers accepting the recommendations after the Claude Code spike. Human answers, 2026-11-26: keep `killed` as shown, accept the reload limit on the approval clock.

- Decision: At Brief and Steps, every running step shows its elapsed time from its entry timestamp, each parallel step has its own clock, and Brief and Steps show the same signals.
- Decision: A step waiting for a permission shows `Waiting for approval` instead of a clock, and its clock starts when it is approved. A denied step is a failed step showing `denied`.
- Decision: A step moved to the background, by the Claude Code timeout or by `run_in_background`, shows `In background` with a running clock until its completion notification. It then becomes `Ran` with its total duration, or `exit N` in red on failure. If the agent is closed and no notification came, it shows `status unknown` and stops counting.
- Decision: A step that never went to the background shows no duration once finished. Durations of an hour or more read like `1h 15m`.
- Decision: The plugin does not simulate progress. It shows no `slow` mark, no silence timer, no line count and no last output line, because Claude Code gives no output while a shell command runs.
- Decision: A stopped step keeps the `canceled` display, the composer follow pill is unchanged, and the gap between two steps shows nothing. Full, answers and errors keep their current rendering.
- Decision: A background command that ends with a `killed` notification (for example after a daemon restart) shows `killed` in red with its total time, as a failed step.
- Decision: After a page reload, a step approved earlier counts from its permission request, because the approval time is only known to a client that saw it live. This limit is accepted.
- Why: Claude Code moves a command to the background at its timeout instead of killing it and sends no running output, so elapsed time, approval and background state are the only honest signals for deciding to let an agent continue or stop it.
- Constraints: Applies to Claude Code on Paseo 0.15.x. Details, scenarios and their visuals are in `docs/policies/agent-activity/running-step.md` and `docs/mockups/agent-activity/running-step.html`; implementation work follows `docs/plans/active/agent-activity-running-step.md`. Changing a rule here needs a new human decision.

## Plugin directory layout

Date: 2026-11-04 · Status: Active
Source: Human request, 2026-11-04: the project is a collection of Paseo plugins, each folder is its own plugin and has a README guiding an agent to install it on the Paseo daemon.

- Decision: Each top-level plugin directory is self-contained, named after the `id` in its `paseo-plugin.json`, with its own `package.json`, `tsconfig.json`, and `npm run typecheck`; there is no shared workspace root.
- Decision: Code lives only in `index.client.tsx` and/or `index.server.ts` plus the `client/`, `server/`, and `shared/` folders the plugin uses.
- Decision: Each plugin has a `README.md` with daemon install instructions, kept in sync with its behavior and `requirements.paseo`; `OVERVIEW.md` exists only for registry-listed plugins.
- Why: An agent must be able to find, typecheck, and install any one plugin without extra context.
- Constraints: Applies to plugin directories only, not to `AGENTS.md`, `docs/`, `.claude/`, or `.ai-workflow/`. Dependencies are duplicated per plugin so plugins install and update independently.

## Radar tracks open items that agents record

Date: 2026-12-21 · Status: Active
Source: Human request, 2026-12-21: track unfinished work that is easy to forget across parallel sessions (suggested follow-ups, unverified or blocked work, items skipped for something more urgent) without guessing from text; build both the automatic recording and a manual review button, and approve the interactive mockup.

- Decision: Radar adds a daemon part that gives every non-bot interactive session the `radar_open_items` agent tool and a system-prompt instruction to record unfinished work and close it when done; items are stored in the agent's metadata.
- Decision: Each item has a kind (Chưa làm, Bị chặn, Chưa kiểm chứng, Agent đề xuất, Chờ bạn chốt), a one-line title, and a full detail the agent writes, because forcing short reports would make them hard to understand.
- Decision: **Giao** adds items as lines in the chat draft and supports picking several items or all of them; sending marks them as given. **Đóng** acts only in Radar and sends nothing to the agent; items the agent completes close themselves.
- Decision: **Rà việc treo** asks the agent to review the whole session and record items with the tool, and lists the items the user closed so they are not added again.
- Decision (Human request, 2026-12-24, approving `docs/mockups/radar/index.html`): Open items are read in the session detail, split by filters, with multi-select across filters.
  List rows show only "N việc chờ", the open items that wait on the user (Chờ bạn chốt, Bị chặn) and are not given yet; an idle session with such items moves to **Chờ xem**.
  This replaces the item previews on cards and the cross-session **Việc còn treo** section.
- Why: Text heuristics miss or misread unfinished work; the agent has the full session context.
- Constraints: Only sessions opened after Radar loads, on hosts running Radar, with providers that accept plugin tools get the tool; recording depends on the agent following the instruction.

## Radar uses one agent report request per session

Date: 2026-12-20 · Status: Retired 2026-12-21
Retired by: Human request, 2026-12-21, after the spec check: remove the agent report feature completely; Radar makes no model calls and relies only on Paseo session evidence.
Source: Human request, 2026-12-20: approve one shared “Hỏi agent” button for all six Radar features for each session.

- Decision: Radar may ask the original session agent for a concise Vietnamese report of user requests, progress with evidence, remaining work, decisions or blockers, recent changes since the prior checkpoint when known, and a reasoned next step.
  The user reviews and edits the request and explicitly confirms before sending.
  Follow-up (Human request, 2026-12-21): pressing the report action now sends the standard request in one tap with the prompt hidden; editing first is optional through **Tùy chỉnh yêu cầu báo cáo**, and the row shows a waiting state.
- Decision: Per the user's follow-up on 2026-12-20, apply the latest relevant reply directly to the inbox, change summary, session memory, suggested drafts, warnings and next action.
  Keep the source report available on demand and fall back to session evidence when it becomes stale.
- Constraints: Never execute tasks or approve permissions from the report; preserve native Paseo permission handling and keep the action targeted to the selected host and session.
