// Reads GitHub issues through `gh api`. Tickets are keyed `repo#12`; a bare
// `#12` takes its repo from the lead's project remote.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { TrackerIssue } from "../contract";
import type { Gh } from "../github";
import type { IssueTracker, TrackerContext, TrackerRef } from "./types";

interface Remote {
  owner: string;
  repo: string;
}

const REMOTE_PATTERNS = [
  /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/,
  /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/,
  /^ssh:\/\/git@github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/,
];

/** Owner and repo of a github.com remote; null for any other host or form. */
export function parseGithubRemote(url: string | null): Remote | null {
  if (!url) return null;
  for (const pattern of REMOTE_PATTERNS) {
    const match = url.trim().match(pattern);
    if (match) return { owner: match[1]!, repo: match[2]! };
  }
  return null;
}

const KEY = /^([\w.-]*)#(\d+)$/;
const OWNER = /^[A-Za-z0-9-]+$/;

/**
 * `repo#12` for a normalized key; a bare `#12` takes `remoteRepo` (the lead's
 * project remote). Null when the key is malformed or no repo is known.
 */
export function githubKey(normalized: string, remoteRepo: string | null): string | null {
  const match = normalized.match(KEY);
  if (!match) return null;
  const [, named, number] = match;
  const repo = named || remoteRepo?.toLowerCase();
  // The repo goes into a `gh api` path.
  if (!repo || repo.startsWith(".")) return null;
  return `${repo}#${number}`;
}

const issueSchema = z.object({
  state: z.string(),
  state_reason: z.string().nullable().optional().catch(null),
  title: z.string(),
  html_url: z.string().nullable().optional().catch(null),
  body: z.string().nullable().optional().catch(null),
  pull_request: z.unknown().optional(),
});

const linkedSchema = z.object({
  number: z.number(),
  title: z.string(),
  html_url: z.string().nullable().optional().catch(null),
});

function stateOf(issue: z.infer<typeof issueSchema>): { stateName: string; stateType: string } {
  if (issue.state === "open") return { stateName: "Open", stateType: "open" };
  if (issue.state_reason === "completed") return { stateName: "Closed", stateType: "completed" };
  return { stateName: "Closed as not planned", stateType: "canceled" };
}

const isNotFound = (error: unknown) => /HTTP 404/.test(String(error));

// execFile errors start with "Command failed: <command>"; gh's own message follows.
function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  return (lines.find((line) => !line.startsWith("Command failed:")) ?? lines[0] ?? "").slice(0, 300);
}

function repoOfIssueUrl(url: string | null | undefined): string | null {
  return url?.match(/^https:\/\/github\.com\/[^/]+\/([^/]+)\/issues\/\d+/)?.[1] ?? null;
}

export class GithubTracker implements IssueTracker {
  readonly id = "github" as const;
  readonly label = "GitHub" as const;
  warning: string | null = null;
  private remotes: Promise<Map<string, Remote>> | null = null;

  constructor(
    private readonly bb: BbPluginApi,
    private readonly gh: Gh,
    private readonly owner: string,
  ) {}

  normalizeKey(raw: string): string {
    return raw.trim().toLowerCase();
  }

  async canonicalKey(raw: string, ctx: TrackerContext): Promise<string | null> {
    const key = this.normalizeKey(raw);
    const named = key.match(KEY)?.[1];
    if (named === undefined) return null;
    // Only a bare `#12` needs the remote, so a named key costs no projects.list.
    return githubKey(key, named ? null : ((await this.remoteOf(ctx.projectId))?.repo ?? null));
  }

  canonicalKeyNow(raw: string, gitRemoteUrl: string | null): string | null {
    return githubKey(this.normalizeKey(raw), parseGithubRemote(gitRemoteUrl)?.repo ?? null);
  }

  async bindings(_leadThreadIds: string[]): Promise<Map<string, TrackerRef>> {
    return new Map();
  }

  async resolve(keys: string[], ctx: TrackerContext): Promise<Map<string, TrackerRef>> {
    const out = new Map<string, TrackerRef>();
    for (const key of keys) {
      // After a failure other than a 404 the rest would fail the same way.
      if (this.warning) break;
      const [, repo, number] = key.match(KEY) ?? [];
      if (!repo || !number) continue;
      const owner = await this.ownerFor(repo, ctx.projectId);
      if (!owner) continue;
      const issue = await this.readIssue(`repos/${owner}/${repo}/issues/${number}`);
      if (!issue) continue;
      out.set(key, {
        key,
        issueId: `${owner}/${repo}#${number}`,
        title: issue.title,
        url: issue.html_url ?? null,
        ...stateOf(issue),
      });
    }
    return out;
  }

  async issue(issueId: string): Promise<TrackerIssue | null> {
    const [, owner, repo, number] = issueId.match(/^([^/\s]+)\/([\w.-]+)#(\d+)$/) ?? [];
    if (!owner || !OWNER.test(owner) || !repo || repo.startsWith(".") || !number) return null;
    const path = `repos/${owner}/${repo}/issues/${number}`;
    const [issue, blocking, parent, subIssues] = await Promise.all([
      this.readIssue(path),
      this.read(`${path}/dependencies/blocking`, z.array(linkedSchema)),
      this.read(`${path}/parent`, linkedSchema),
      this.read(`${path}/sub_issues`, z.array(linkedSchema)),
    ]);
    if (!issue) return null;
    const link = (linked: z.infer<typeof linkedSchema>) => ({
      identifier: `${(repoOfIssueUrl(linked.html_url) ?? repo).toLowerCase()}#${linked.number}`,
      title: linked.title,
    });
    return {
      identifier: `${repo.toLowerCase()}#${number}`,
      title: issue.title,
      url: issue.html_url ?? null,
      stateName: stateOf(issue).stateName,
      description: issue.body ?? null,
      blocks: (blocking ?? []).map(link),
      related: [...(parent ? [parent] : []), ...(subIssues ?? [])].map(link),
    };
  }

  matchesBranch(key: string, branch: string): boolean {
    const number = key.split("#")[1];
    if (!number) return false;
    // A Code Review Workspace ref is `base...head`; only the head names the ticket.
    const head = branch.split("...").at(-1) ?? "";
    return new RegExp(`^${number}(-|$)`).test(head.split("/").at(-1) ?? "");
  }

  matchesPlanFile(key: string, fileName: string): boolean {
    const [repo, number] = key.toLowerCase().split("#");
    if (!repo || !number) return false;
    // Anchored after the date, so `api#12` does not match an `accounts-api-12` plan.
    return new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${repo.replace(/\./g, "\\.")}-${number}-`).test(fileName.toLowerCase());
  }

  private async ownerFor(repo: string, projectId: string | null): Promise<string | null> {
    if (repo.startsWith(".")) return null;
    const remote = await this.remoteOf(projectId);
    const owner = remote && remote.repo.toLowerCase() === repo ? remote.owner : this.owner.trim();
    return owner && OWNER.test(owner) ? owner : null;
  }

  /** The issues endpoint also serves pull requests; those are not issues. */
  private async readIssue(path: string): Promise<z.infer<typeof issueSchema> | null> {
    const issue = await this.read(path, issueSchema);
    return issue && issue.pull_request === undefined ? issue : null;
  }

  private async remoteOf(projectId: string | null): Promise<Remote | null> {
    if (!projectId) return null;
    this.remotes ??= this.bb.sdk.projects
      .list()
      .then((projects) => {
        const out = new Map<string, Remote>();
        for (const project of projects) {
          const remote = parseGithubRemote(project.gitRemoteUrl);
          if (remote) out.set(project.id, remote);
        }
        return out;
      })
      .catch((error: unknown) => {
        this.bb.log.warn(`projects for GitHub remotes: ${String(error)}`);
        this.warning = `GitHub issues unavailable: ${firstLine(error)}`;
        return new Map<string, Remote>();
      });
    return (await this.remotes).get(projectId) ?? null;
  }

  /** A 404 is no data; any other failure also sets `warning`. */
  private async read<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
    try {
      return schema.parse(JSON.parse(await this.gh(["api", path])));
    } catch (error) {
      if (isNotFound(error)) return null;
      this.bb.log.warn(`gh api ${path}: ${String(error).slice(0, 300)}`);
      this.warning = `GitHub issues unavailable: ${firstLine(error)}`;
      return null;
    }
  }
}
