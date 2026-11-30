import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { Integrations } from "../contract";
import type { Gh } from "../github";
import type { BoardOptions } from "../options";
import { LinearTracker } from "./linear";
import type { IssueTracker } from "./types";

export type { IssueTracker, TrackerContext, TrackerRef } from "./types";

export function trackerFor(
  options: BoardOptions,
  deps: { bb: BbPluginApi; gh: Gh; integrations: () => Integrations },
): IssueTracker {
  if (options.issueTracker === "linear") return new LinearTracker(deps.bb, deps.integrations);
  return githubPlaceholder;
}

// Keeps GitHub boards working by title until GitHub issues can be read.
const githubPlaceholder: IssueTracker = {
  id: "github",
  label: "GitHub",
  warning: null,
  normalizeKey: (raw) => raw.trim(),
  canonicalKey: async (raw) => raw.trim(),
  bindings: async () => new Map(),
  resolve: async () => new Map(),
  issue: async () => null,
  matchesBranch: (key, branch) => branch.toLowerCase().includes(key.toLowerCase()),
  planTag: (key) => `-${key.toLowerCase().replace(/-/g, "")}-`,
};
