import type { TrackerIssue } from "../contract";
import type { TrackerId } from "../options";

export interface TrackerRef {
  key: string;
  issueId: string | null;
  title: string | null;
  url: string | null;
  stateName: string | null;
  stateType: string | null;
}

export interface TrackerContext {
  threadId: string;
  projectId: string | null;
}

/** Where a board's tickets live. Lookups never throw; a failure comes back empty and sets `warning`. */
export interface IssueTracker {
  readonly id: TrackerId;
  readonly label: "Linear" | "GitHub";
  /** Case and form only; never resolves a repo. */
  normalizeKey(raw: string): string;
  /** Full key for a title match or agent input, or null when it cannot be resolved. */
  canonicalKey(raw: string, ctx: TrackerContext): Promise<string | null>;
  /**
   * `canonicalKey` without I/O, for a caller that already has the lead's project
   * remote (agent configuration, which must answer synchronously).
   */
  canonicalKeyNow(raw: string, gitRemoteUrl: string | null): string | null;
  /** Issue bindings by lead thread id (Linear's thread binding; GitHub returns an empty map). */
  bindings(leadThreadIds: string[]): Promise<Map<string, TrackerRef>>;
  resolve(keys: string[], ctx: TrackerContext): Promise<Map<string, TrackerRef>>;
  issue(issueId: string): Promise<TrackerIssue | null>;
  matchesBranch(key: string, branch: string): boolean;
  /** Whether a `<date>-<key>-<slug>.md` file in the plans folder is this ticket's plan. */
  matchesPlanFile(key: string, fileName: string): boolean;
  /** Last failure this sweep, for the sweep warning; null when fine. */
  readonly warning: string | null;
}
