# Changelog

## Unreleased

- Code Review Workspace 1.10 or newer: agents review their folder with `bb review` and report on each comment you send. The board reads where each review stands from Code Review Workspace's published status and finds it by the ticket's folder or threads. A ticket's page has Open review / Review changes. An older Code Review Workspace counts as missing.
- A review's branch names a ticket only by its whole key: ABC-1 no longer matches `abc-12`, and on GitHub boards `12-` no longer matches `123-`.
- A click anywhere on a ticket's card opens its page.
- Links on the board look like links, and a plan card in Waiting on you opens its review from a click anywhere on it.
- The board no longer polls Code Review Workspace on a timer: it re-reads reviews after activity on a ticket's threads, and when the board page opens or comes back into view.
- A ticket thread spawned with a prompt now gets the board's tools, the conductor skill and the board's rules in its first session. That session could start before the board had found the thread, and then ran without them. The thread's role now comes from its parent and title when its session starts, the same way the board finds tickets, and the board records it straight away.

## 0.7.0

- Review plan and the ticket page open on GitHub boards again. A key with `#` (`repo#12`) reached the page still encoded, so it said "sous%2388 has no plan yet". Ticket keys now survive the trip through the board's URL whatever they contain.
- Hand a board to another orchestrator thread, for example when the old one died: `bb conductor board set <id> --orchestrator <thread id>`, or **Change…** next to the orchestrator in Settings. The board keeps its id, options, tickets, reported stages, decisions, history and plan rounds.
- The old orchestrator's child threads, archived ones too, and ticket threads left without a parent move under the new thread. `--keep-children` (or the box in Settings) leaves them in place; threads that cannot be moved are listed.
- The new thread must exist, not be archived, not run another board and not be one of the board's ticket threads. `boards.update` with an orchestrator goes through the same checks.
- Boards keep a history of orchestrator changes, shown under the orchestrator in Settings.

## 0.6.0

- Each board has an Issue tracker setting: Linear (default) or GitHub Issues. Switching keeps the tickets and clears their issue data.
- On GitHub boards, keys look like `repo#12`, branches start with the issue number, and the board reads state through `gh` on the bb server.
- Cards, the ticket page and the thread row name the board's tracker; "GitHub says Done; N PRs still open" on GitHub boards.
- Changing the tracker in Settings swaps the ticket key pattern to the new tracker's default unless you customised it.
- Changing one board setting no longer resets the others to their defaults.
- A failed Linear lookup now shows as the board's sweep warning instead of only in the log.

## 0.5.3

- A plan reaches you only when the agent submits it with `conductor_submit_plan`, which also refuses while the ticket has open decisions. A plan file in the plans folder no longer opens a round on its own; the ticket page shows it as an unsubmitted draft.
- Rounds an earlier version opened from the plans folder are withdrawn on the first sweep, with the reason in the ticket's history.

## 0.5.2

- Linear's Done counts only once every PR on the ticket is merged or closed. Linear often closes a ticket when the first PR of a chain merges; the board now keeps the ticket at its PR or reported stage (In review, Draft PRs, …) instead of showing it Done, hiding it and archiving its threads.
- The card says "Linear says Done; N PRs still open" while that is the case.
- This replaces 0.3.1's rule that a held or draft PR does not keep a Linear-Done ticket out of Done: held, draft and unpushed PRs now keep it out too.

## 0.5.1

- Plans wait for answers: `conductor_submit_plan` refuses a plan while the ticket has open decisions, naming them and telling the agent to fold the answers in first.
- Withdraw a plan round: the new `conductor_withdraw_plan` tool and `bb conductor withdraw-plan <key> [--note]` take an open round off the board and put the ticket back in Planning.
- An agent that asks a decision while its plan round is open withdraws the round, so you never review a plan that is about to change. The ticket's history says why.
- The plan rule and the agent skill say: decisions first, then the plan; any answer folded in means a new round. The skill also documents the Blocked stage.

## 0.5.0

- New Blocked stage. Agents report `blocked` with `blockedBy` (up to 5 ticket keys) and the reason as the note, or just a note for outside work; `bb conductor report <key> --stage blocked --blocked-by <key> --note ...` does the same. Any other stage clears it.
- Blocked tickets get their own section on the board, apart from Building. The card names what the ticket waits on, links to those tickets and shows how each moved since.
- When a blocking ticket is Done, the card says so with a **Tell the agent** button. New board setting "Tell blocked agents automatically when their blocker is Done" (off by default) sends that message once every blocking ticket is Done.
- A code review or plan round waiting on you, and Done in Linear, still show ahead of Blocked. Next PR to open skips Blocked tickets.
- The "Report stages" agent rule tells agents to report blocked with the blocking key and end their turn.

## 0.4.2

- A submitted plan round is never superseded by the plans folder. When the agent edits the file after submitting, the round keeps the copy you review and says the file changed; the agent's next submission opens the next round.
- The plans folder opens rounds only for tickets whose agent never submitted a plan. Editing that file refreshes the open round in place, unless you already marked it up.
- Messages relayed from other threads, such as the orchestrator's, no longer close a round. Only your decision, your own reply in the agent's thread (for a round found in the plans folder) or the agent's resubmission does.
- A ticket shows Plan review only while a round waits on you; a plan-review report without one reads as Planning.

## 0.4.1

- Archiving no longer keeps a merged ticket as "branch not on the remote" after GitHub deleted its branch: when the worktree's commit is the head of one of the ticket's merged PRs, it counts as pushed. Commits GitHub never received still keep the ticket.

## 0.4.0

- Done tickets leave the board after a few days (3 by default) or once their threads are archived, and the sidebar lists only open tickets. A filterable Done list, from the board or the sidebar's "Done (N)" row, keeps every Done ticket with its history.
- Done tickets' decisions, plans and review rounds no longer count in the badge, the inbox or Waiting on you.
- New board setting "Archive a ticket's threads when it's Done" (off by default). It archives a Done ticket's lead and implementer threads only when no PR is open, the agents are idle, nothing waits on you and every worktree is clean and pushed. Otherwise the ticket shows why it is kept.
- Unarchive on a ticket brings its threads back and rebuilds removed worktrees. `bb conductor unarchive <key>` does the same.
- The ticket's history records when it became Done and when its threads were archived or unarchived, including by hand in bb.
- `bb conductor tickets` lists open tickets; `--done` or `--all` shows the rest.
- Fix: the plans-folder fallback read a worktree's commit count from the wrong field, so it always thought a worktree had no commits.

## 0.3.1

- Tickets move from In milestone to Done once their merged PRs reach the default branch: the milestone's release PR merged after them, or the milestone branch is an ancestor of the default branch. Needs `gh` logged in on the bb server.
- Tickets are Done when Linear has the issue in a completed state, even with a held or draft PR left open.
- Held and closed PRs no longer keep a ticket out of In milestone.
- Linear state is read on every sweep, also for tickets without a thread binding of their own.

## 0.3.0

- Plan review: `conductor_submit_plan`, a review page with comment, remove and replace marks, approve (with notes) or request changes, round history and a diff between revisions.
- Plan rounds join decisions in Waiting on you, the inbox, the badge and the thread row icon.
- A waiting plan in the plans folder opens a round on its own.
- The "Plan rounds" rule now tells agents to submit plan files.
- After you approve a plan or request changes, an Up next bar offers the next waiting plan, the board's open decisions, or the way back to the board.
- A plan's YAML front matter shows as a code block.
- A custom Conductor icon in the rail and the plugin list, by Andrew Bird (#1).

## 0.2.2

- README screenshots from a demo board.

## 0.2.1

- Fix installing from git: the frontend no longer needs the plugin SDK package at runtime, which git installs leave out.

## 0.2.0

- Renamed from Phase Board to Conductor (plugin id `conductor`, CLI `bb conductor`, tools `conductor_ask_decision` and `conductor_report_stage`).
- Boards: one per orchestrator thread, several per bb, started from a thread's menu, the board page or the CLI.
- Per-board settings: ticket key pattern, milestones from branch names, plans folder, GitHub owner, your name for agents, rule switches and your own agent rules.
- Works without the Linear and Code Review Workspace plugins.
- `bb conductor import-phase-board` moves a Phase Board install's data, and the old `pb_*` tool names keep working for agents started before the rename.

## 0.1.0

- Phase Board: decision inbox, ticket board by stage, PR stacks, review rounds, the orchestrator in the side panel.
