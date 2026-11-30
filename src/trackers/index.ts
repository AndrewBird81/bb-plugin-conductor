import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { Integrations } from "../contract";
import type { Gh } from "../github";
import type { BoardOptions } from "../options";
import { GithubTracker } from "./github";
import { LinearTracker } from "./linear";
import type { IssueTracker } from "./types";

export type { IssueTracker, TrackerContext, TrackerRef } from "./types";

export function trackerFor(
  options: BoardOptions,
  deps: { bb: BbPluginApi; gh: Gh; integrations: () => Integrations },
): IssueTracker {
  if (options.issueTracker === "linear") return new LinearTracker(deps.bb, deps.integrations);
  return new GithubTracker(deps.bb, deps.gh, options.githubOwner);
}
