---
name: conductor-setup
description: Set up and use the Conductor plugin's boards. Use when the user asks to start a Conductor board, make a thread an orchestrator, hand a board to a new orchestrator thread, change a board's rules or options, or move data from the Phase Board plugin.
---

# Setting up Conductor

A Conductor board follows one orchestrator thread. Every child thread of that
orchestrator whose title holds a ticket key (or that the Linear plugin binds to
an issue) is a ticket; the child threads of a ticket thread are its
implementers. Other children show under "Other work".

## Start a board

- In bb: open a thread's menu and choose **Use as a Conductor board**, or open
  **Conductor** in the left rail and pick a thread or start a new orchestrator.
- From a shell: `bb conductor board create --thread <thread id> [--name …]`.
- `bb conductor board list` shows boards; `bb conductor board remove <id>`
  removes one (threads are untouched).

## Change the orchestrator

When a board's orchestrator thread dies, or the user wants a new one, hand the
board over; do not create a new board (that loses decisions, history and plan
rounds, and reported stages fall back to inferred ones).

- From a shell: `bb conductor board set <id> --orchestrator <thread id>`.
- In bb: the board's **Settings** page, **Change…** next to Orchestrator thread.

The board keeps its id, options, tickets, reported stages, decisions, history
and plan rounds. The old orchestrator's child threads (archived ones too), and
ticket threads left without a parent, move under the new thread. With
`--keep-children` they stay put: existing tickets stay on the board, but new
tickets are only found under the new thread; move threads by hand with
`bb thread update <id> --parent-thread <thread id>`. The new thread must exist,
not be archived, not run another board and not be a ticket thread on this
board. The change is recorded in the board's history, shown in Settings.

## Options and rules

Change them on the board's **Settings** page, or with
`bb conductor board set <id> …`:

- `--ticket-pattern`: regex for ticket keys in thread titles (default
  `[A-Z][A-Z0-9]+-\d+`).
- `--milestone-pattern` and `--milestone-label`: read a milestone from the base
  branch, for example `^m(\d+)-` with label `M$1`. Empty turns milestones off.
- `--plans-dir`: a folder of `<date>-<key>-<slug>.md` plan files on the bb
  server; lets the board see a plan waiting for review.
- `--github-owner`: builds PR links when agents report `repo#123`.
- `--user-name`: how agents refer to you.
- `--on` / `--off` with rule ids: `askDecisions`, `reportStages`, `planRounds`,
  `onePrAtATime`, `splitPrs`, `oneAgentPerTicket`, `codeReviewRounds`.
- `--extra-rules` (or `--extra-rules-stdin`): your own text for every ticket
  agent on the board.

Agents get rule changes when their next session starts.

## Plan review

Agents send plans with `conductor_submit_plan`; only a submitted plan reaches
the user. With a plans folder set, a `<date>-<key>-<slug>.md` file there shows
on the ticket page as an unsubmitted draft. Open a plan
from Waiting on you, the ticket card or the ticket page, select text to
comment on it, remove it or replace it, and approve or request changes. The
marks go to the agent as one message; every round keeps its copy of the plan,
with a diff against the round before.

## Optional plugins

- **Linear**: issue titles, state, description and relations. A board can read
  issues from GitHub Issues instead (Settings, Issue tracker). Keys are then
  `repo#12`, branches start with the issue number, and lookups use `gh` on the
  bb server. A CLI `bb conductor report` needs the full `repo#12` key; a bare
  `#12` only resolves from an agent's thread.
- **Code Review Workspace** (1.10 or newer; older counts as missing): reviews
  of each ticket's folder and threads waiting on you, and **Review changes**
  on the ticket page.
- **GitHub PR Status** (bundled): the PR of each ticket's branch.

Without them the board still works from thread titles and agent reports.

## Moving from Phase Board

With both plugins installed, run `bb conductor import-phase-board` once. It
creates a board from Phase Board's settings with every rule switch on and
copies tickets, decisions and history. Then remove Phase Board.
