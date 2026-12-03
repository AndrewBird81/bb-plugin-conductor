import { useEffect, useState, type ReactNode } from "react";
import { experimental_useRpcMutation as useRpcMutation } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { rpcContract, type BoardEvent } from "../src/contract";
import { agentInstructions, INSTRUCTIONS_LIMIT, defaultTicketPattern, RULES, TRACKER_IDS, TRACKER_LABELS, type BoardOptions, type RuleId, type TrackerId } from "../src/options";
import { errorText, formatTime, useBoards, useGo } from "./hooks";

type TextField = Exclude<
  keyof BoardOptions,
  "rules" | "extraRules" | "archiveDoneThreads" | "doneRecentDays" | "tellBlockedAgents" | "issueTracker"
>;

const FIELDS: { key: TextField; label: string; hint: string; placeholder?: string }[] = [
  { key: "userName", label: "Your name for agents", hint: "How agents refer to you in questions and messages." },
  {
    key: "ticketPattern",
    label: "Ticket key pattern",
    hint: "Regular expression for ticket keys in thread titles. Threads without a key show under Other work.",
  },
  {
    key: "milestonePattern",
    label: "Milestone pattern",
    hint: "Regular expression on a ticket's base branch. Leave empty to turn milestones off.",
    placeholder: "^m(\\d+)-",
  },
  { key: "milestoneLabel", label: "Milestone label", hint: "Made from the match; $1 is the first group.", placeholder: "M$1" },
  {
    key: "plansDir",
    label: "Plans folder",
    hint: "Folder on the bb server with <date>-<key>-<slug>.md plans. A ticket's page shows its file there as a draft until the agent submits it.",
  },
  { key: "githubOwner", label: "GitHub owner", hint: "Builds PR links when agents report repo#123." },
];

export function BoardSettings({ boardId }: { boardId: number }) {
  const go = useGo();
  const { data } = useBoards();
  const board = data?.boards.find((b) => b.id === boardId);
  const update = useRpcMutation({ contract: rpcContract, method: "boards.update" });
  const remove = useRpcMutation({ contract: rpcContract, method: "boards.remove" });
  const [name, setName] = useState("");
  const [options, setOptions] = useState<BoardOptions | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (board && options === null) {
      setName(board.name);
      setOptions(board.options);
    }
  }, [board, options]);

  if (!board || !options) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const codeReview = data?.integrations.codeReview ?? false;
  const preview = agentInstructions({ name, options }, { key: options.issueTracker === "github" ? "web#12" : "ABC-123", role: "lead" }, { codeReview });
  const set = (patch: Partial<BoardOptions>) => {
    setOptions({ ...options, ...patch });
    setSaved(false);
  };
  const setRule = (id: RuleId, on: boolean) => set({ rules: { ...options.rules, [id]: on } });

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void update
          .mutate({ boardId, name: name.trim() || board.name, options })
          .then(() => setSaved(true), () => {});
      }}
    >
      <div className="flex items-center gap-3">
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => go.board(boardId)}>
          Back to the board
        </button>
      </div>
      <h1 className="text-lg font-semibold">Board settings</h1>

      <Field label="Board name" hint="Shown in the sidebar and the title bar.">
        <Input value={name} onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }} />
      </Field>
      <Field
        label="Orchestrator thread"
        hint="The thread whose children are this board's tickets. Change it to hand the board to a new thread, for example when the old one died; tickets, decisions, history and plans stay."
      >
        <OrchestratorField boardId={boardId} current={board.orchestratorThreadId} history={board.history} />
      </Field>
      <Field
        label="Issue tracker"
        hint="Where tickets' issues live. Switching on a board with tickets keeps them but clears their issue data."
      >
        <select
          aria-label="Issue tracker"
          value={options.issueTracker}
          onChange={(event) => {
            const issueTracker = event.target.value as TrackerId;
            // A default pattern follows the tracker; the server also swaps it, this keeps the field in step.
            const wasDefault = options.ticketPattern === defaultTicketPattern(options.issueTracker);
            set({ issueTracker, ...(wasDefault ? { ticketPattern: defaultTicketPattern(issueTracker) } : {}) });
          }}
          className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
        >
          {TRACKER_IDS.map((id) => (
            <option key={id} value={id}>
              {id === "github" ? "GitHub Issues" : TRACKER_LABELS[id]}
            </option>
          ))}
        </select>
      </Field>
      {FIELDS.map((field) => (
        <Field key={field.key} label={field.label} hint={field.hint}>
          <Input
            value={options[field.key]}
            placeholder={field.placeholder}
            onChange={(event) => set({ [field.key]: event.target.value } as Partial<BoardOptions>)}
          />
        </Field>
      ))}

      <section className="space-y-3" aria-label="Done tickets">
        <h2 className="text-sm font-semibold">Done tickets</h2>
        <Field label="Days on the board" hint="Done tickets stay on the board this long; then they move to the Done list.">
          <Input
            type="number"
            min={0}
            max={365}
            value={options.doneRecentDays}
            onChange={(event) => set({ doneRecentDays: Math.max(0, Math.min(365, Math.trunc(Number(event.target.value) || 0))) })}
            className="w-24"
          />
        </Field>
        <label className="flex gap-3 text-sm">
          <Checkbox
            checked={options.archiveDoneThreads}
            onCheckedChange={(checked) => set({ archiveDoneThreads: checked === true })}
            aria-label="Archive a ticket's threads when it's Done"
            className="mt-0.5"
          />
          <span>
            <span className="font-medium">Archive a ticket's threads when it's Done</span>
            <span className="block text-muted-foreground">
              Once no PR is open, the agents are idle, nothing waits on you and every worktree is clean and pushed. bb
              may then remove the worktree folders; Unarchive on the ticket brings them back.
            </span>
          </span>
        </label>
      </section>

      <section className="space-y-3" aria-label="Blocked tickets">
        <h2 className="text-sm font-semibold">Blocked tickets</h2>
        <label className="flex gap-3 text-sm">
          <Checkbox
            checked={options.tellBlockedAgents}
            onCheckedChange={(checked) => set({ tellBlockedAgents: checked === true })}
            aria-label="Tell blocked agents automatically when their blocker is Done"
            className="mt-0.5"
          />
          <span>
            <span className="font-medium">Tell blocked agents automatically when their blocker is Done</span>
            <span className="block text-muted-foreground">
              Off: the card shows it and a Tell the agent button. On: the board sends the message once every ticket the
              agent waits on is Done.
            </span>
          </span>
        </label>
      </section>

      <section className="space-y-3" aria-label="Agent rules">
        <div>
          <h2 className="text-sm font-semibold">Agent rules</h2>
          <p className="text-xs text-muted-foreground">
            What this board's ticket agents are told. Agents pick up changes when their next session starts.
          </p>
        </div>
        {RULES.map((rule) => {
          const unavailable = rule.needs === "code-review-workspace" && !codeReview;
          return (
            <label key={rule.id} className="flex gap-3 text-sm">
              <Checkbox
                checked={options.rules[rule.id]}
                disabled={unavailable}
                onCheckedChange={(checked) => setRule(rule.id, checked === true)}
                aria-label={rule.title}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">{rule.title}</span>
                <span className="block text-muted-foreground">
                  {unavailable ? "Needs the Code Review Workspace plugin, version 1.10 or newer." : rule.summary}
                </span>
              </span>
            </label>
          );
        })}
        <Field label="Your own rules" hint="Added to every ticket agent on this board, after the switches above.">
          <textarea
            value={options.extraRules}
            maxLength={3000}
            rows={6}
            onChange={(event) => set({ extraRules: event.target.value })}
            className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </Field>
        <p className={preview.length > INSTRUCTIONS_LIMIT * 0.9 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {preview.length} of {INSTRUCTIONS_LIMIT} characters bb passes to each agent.
        </p>
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">What an agent sees</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border p-3">{preview}</pre>
        </details>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={update.isPending}>
          Save
        </Button>
        {saved && <span className="text-sm text-muted-foreground">Saved.</span>}
        {(update.error ?? remove.error) && (
          <span role="alert" className="text-sm text-destructive">
            {errorText(update.error ?? remove.error)}
          </span>
        )}
        <span className="ml-auto" />
        {confirmRemove ? (
          <>
            <span className="text-sm">Remove this board, its decisions and history? Threads stay.</span>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void remove.mutate({ boardId }).then(() => go.start(), () => {})}
            >
              Remove board
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirmRemove(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>
            Remove board…
          </Button>
        )}
      </div>
    </form>
  );
}

/** Its own form action, not part of Save: it moves threads in bb straight away. */
function OrchestratorField({
  boardId,
  current,
  history,
}: {
  boardId: number;
  current: string;
  history: BoardEvent[];
}) {
  const change = useRpcMutation({ contract: rpcContract, method: "boards.setOrchestrator" });
  const [editing, setEditing] = useState(false);
  const [threadId, setThreadId] = useState("");
  const [moveChildren, setMoveChildren] = useState(true);
  const [result, setResult] = useState<string | null>(null);

  const submit = () =>
    void change.mutate({ boardId, threadId: threadId.trim(), moveChildren }).then(({ moved, failed }) => {
      setEditing(false);
      setThreadId("");
      setResult(
        [
          moveChildren ? `Moved ${moved.length} thread${moved.length === 1 ? "" : "s"} under it.` : "Child threads were left in place.",
          failed.length ? `Could not move ${failed.map((f) => f.threadId).join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    }, () => {});

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <code className="text-xs">{current}</code>
        {!editing && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Change…
          </Button>
        )}
      </div>
      {editing && (
        <div className="space-y-2" role="group" aria-label="Change the orchestrator">
          <Input
            aria-label="New orchestrator thread id"
            placeholder="thr_…"
            value={threadId}
            onChange={(event) => setThreadId(event.target.value)}
            onKeyDown={(event) => {
              // Enter would submit the settings form.
              if (event.key === "Enter") {
                event.preventDefault();
                if (threadId.trim()) submit();
              }
            }}
          />
          <label className="flex gap-3 text-sm">
            <Checkbox
              checked={moveChildren}
              onCheckedChange={(checked) => setMoveChildren(checked === true)}
              aria-label="Move the old orchestrator's child threads to the new one"
              className="mt-0.5"
            />
            <span className="text-muted-foreground">
              Move the old orchestrator's child threads, archived ones too, to the new one. Off: move them yourself, or the board
              keeps the tickets it has but finds no new ones under them.
            </span>
          </label>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={!threadId.trim() || change.isPending} onClick={submit}>
              Change orchestrator
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {change.error && (
        <p role="alert" className="text-xs text-destructive">
          {errorText(change.error)}
        </p>
      )}
      {result && <p className="text-xs text-muted-foreground">{result}</p>}
      {history.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground" aria-label="Orchestrator history">
          {history.map((event, i) => (
            <li key={i}>
              {formatTime(event.at)}: {event.note}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 text-sm md:grid-cols-[200px_minmax(0,1fr)] md:gap-4">
      <div>
        <div className="font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      <div>{children}</div>
    </div>
  );
}
