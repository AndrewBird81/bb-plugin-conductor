import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { Role } from "./contract";
import type { BoardStore, DiscoveredTicket } from "./store";
import type { IssueTracker } from "./trackers";

export interface ThreadRole {
  boardId: number;
  ticketKey: string;
  role: Role;
}

/** The ticket key a lead's title names, as written; null when it names none. */
export function titleTicketMatch(title: string | null | undefined, ticketPattern: RegExp): string | null {
  return title?.match(ticketPattern)?.[0] ?? null;
}

/** What `ticketRoleOf` needs about a thread, all known without I/O. */
export interface ThreadFacts {
  id: string;
  title: string | null;
  parentThreadId: string | null;
  /** The thread's project remote, for a bare GitHub `#12`. */
  gitRemoteUrl: string | null;
}

/** The boards and ticket links discovery has recorded so far. */
export interface BoardLookup {
  /** The board this thread orchestrates, with its title rules. */
  orchestratedBy(threadId: string): { boardId: number; ticketPattern: RegExp; tracker: IssueTracker } | null;
  /** Tickets this thread leads. */
  ledBy(threadId: string): { boardId: number; ticketKey: string }[];
}

/**
 * The ticket role discovery would give a thread, worked out from its parent
 * and title alone, for a thread the last sweep has not reached yet. Same
 * rules as `discoverTickets`: an orchestrator's child whose title names a
 * ticket leads it, and a lead's child implements the lead's ticket. A tracker
 * binding without a key in the title is only seen by a sweep, so it yields
 * null here. Orchestrators are never ticket threads.
 */
export function ticketRoleOf(thread: ThreadFacts, boards: BoardLookup): ThreadRole | null {
  if (!thread.parentThreadId || boards.orchestratedBy(thread.id)) return null;
  const board = boards.orchestratedBy(thread.parentThreadId);
  if (board) {
    const matched = titleTicketMatch(thread.title, board.ticketPattern);
    const key = matched ? board.tracker.canonicalKeyNow(matched, thread.gitRemoteUrl) : null;
    return key ? { boardId: board.boardId, ticketKey: key, role: "lead" } : null;
  }
  const [led] = boards.ledBy(thread.parentThreadId);
  return led ? { boardId: led.boardId, ticketKey: led.ticketKey, role: "implementer" } : null;
}

export interface DiscoveryResult {
  tickets: number;
  /** Tickets whose tracker state came from a thread binding this sweep. */
  bound: Set<string>;
  /** Set when the tracker could not be read; tickets then come from titles. */
  warning: string | null;
}

/**
 * Tickets are the orchestrator's direct children (the leads); a lead's own
 * children are that ticket's implementers. The ticket key comes from the
 * tracker's binding, else from the lead's title.
 */
export async function discoverTickets(
  bb: BbPluginApi,
  store: BoardStore,
  orchestratorThreadId: string,
  ticketPattern: RegExp,
  tracker: IssueTracker,
): Promise<DiscoveryResult> {
  const leads = (
    await bb.sdk.threads.list({ parentThreadId: orchestratorThreadId, limit: 200 })
  ).sort((a, b) => a.createdAt - b.createdAt);
  if (leads.length === 0) return { tickets: 0, bound: new Set(), warning: null };

  const bindings = await tracker.bindings(leads.map((lead) => lead.id));

  const projectNames = new Map(
    (await bb.sdk.projects.list()).map((project) => [project.id, project.name]),
  );
  const roles = new Map<string, ThreadRole>();
  let count = 0;

  for (const lead of leads) {
    const binding = bindings.get(lead.id);
    const matched = titleTicketMatch(lead.title, ticketPattern);
    const key =
      binding?.key ??
      (matched ? await tracker.canonicalKey(matched, { threadId: lead.id, projectId: lead.projectId }) : null);
    if (key === null) continue;

    const environment = lead.environmentId
      ? await bb.sdk.environments
          .get({ environmentId: lead.environmentId })
          .catch(() => null)
      : null;
    const implementers = await bb.sdk.threads.list({ parentThreadId: lead.id, limit: 50 });

    const found: DiscoveredTicket = {
      key,
      title: binding?.title ?? stripKey(lead.title ?? key, matched ?? key),
      repo: projectNames.get(lead.projectId) ?? null,
      projectId: lead.projectId,
      trackerUrl: binding?.url ?? null,
      trackerIssueId: binding?.issueId ?? null,
      trackerState: binding?.stateName ?? null,
      trackerStateType: binding?.stateType ?? null,
      leadThreadId: lead.id,
      environmentId: lead.environmentId,
      branch: environment?.branchName ?? null,
      base: environment?.mergeBaseBranch ?? environment?.baseBranch ?? null,
      implementerThreadIds: implementers.map((thread) => thread.id),
    };
    store.upsertDiscovered(found);
    roles.set(lead.id, { boardId: store.boardId, ticketKey: key, role: "lead" });
    for (const id of found.implementerThreadIds) {
      roles.set(id, { boardId: store.boardId, ticketKey: key, role: "implementer" });
    }
    count += 1;
  }

  await writeThreadMetadata(bb, roles);
  return { tickets: count, bound: new Set([...bindings.values()].map((b) => b.key)), warning: tracker.warning };
}

/** Writes `{boardId, ticketKey, role}` only where it changed, so a sweep is cheap. */
async function writeThreadMetadata(
  bb: BbPluginApi,
  roles: Map<string, ThreadRole>,
): Promise<void> {
  const ids = [...roles.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const { threads } = await bb.sdk.threads.experimental_listPluginMetadata({ threadIds: batch });
    const current = new Map(threads.map((row) => [row.threadId, row.metadata]));
    for (const threadId of batch) {
      const want = roles.get(threadId)!;
      const have = current.get(threadId);
      if (have?.boardId === want.boardId && have?.ticketKey === want.ticketKey && have?.role === want.role) continue;
      await bb.sdk.threads.updatePluginMetadata({ threadId, set: { ...want } });
    }
  }
}

function stripKey(title: string, key: string): string {
  const rest = title.replace(key, "").trim();
  return rest === "" ? key : rest;
}
