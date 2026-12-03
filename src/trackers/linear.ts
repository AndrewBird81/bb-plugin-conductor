// Reads issues from the linear plugin over its RPC. Its contract is not
// published, so parse only the fields we use and treat any failure as
// "no data" rather than failing the board.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Integrations, TrackerIssue } from "../contract";
import type { IssueTracker, TrackerContext, TrackerRef } from "./types";

const bindingsSchema = z.object({
  threads: z.record(
    z.string(),
    z.object({
      binding: z
        .object({
          issueId: z.string(),
          identifier: z.string(),
          title: z.string(),
          stateName: z.string().nullable().catch(null),
          tone: z.string().nullable().optional().catch(null),
          url: z.string().nullable().catch(null),
        })
        .nullable()
        .catch(null),
    }),
  ),
});

const relationSchema = z
  .array(z.object({ identifier: z.string(), title: z.string() }))
  .catch([]);

const issueSchema = z.object({
  result: z.object({
    detail: z
      .object({
        identifier: z.string(),
        title: z.string(),
        url: z.string().nullable().catch(null),
        stateName: z.string().nullable().catch(null),
        description: z.string().nullable().catch(null),
        relations: z
          .object({ blocks: relationSchema, related: relationSchema })
          .catch({ blocks: [], related: [] }),
      })
      .nullable()
      .catch(null),
  }),
});

const resolvedSchema = z.object({
  issues: z.array(
    z.object({
      id: z.string().catch(""),
      identifier: z.string(),
      title: z.string(),
      stateName: z.string().nullable().catch(null),
      tone: z.string().nullable().optional().catch(null),
      url: z.string().nullable().optional().catch(null),
    }),
  ),
});

// The linear plugin caps one call; it leaves out ids past its cap.
const LINEAR_BATCH = 100;

export class LinearTracker implements IssueTracker {
  readonly id = "linear" as const;
  readonly label = "Linear" as const;
  warning: string | null = null;

  constructor(
    private readonly bb: BbPluginApi,
    private readonly integrations: () => Integrations,
  ) {}

  private get available(): boolean {
    return this.integrations().linear;
  }

  normalizeKey(raw: string): string {
    return raw.trim().toUpperCase();
  }

  async canonicalKey(raw: string, _ctx: TrackerContext): Promise<string | null> {
    return this.normalizeKey(raw);
  }

  canonicalKeyNow(raw: string, _gitRemoteUrl: string | null): string | null {
    return this.normalizeKey(raw);
  }

  async bindings(leadThreadIds: string[]): Promise<Map<string, TrackerRef>> {
    const out = new Map<string, TrackerRef>();
    if (!this.available) return out;
    try {
      for (let i = 0; i < leadThreadIds.length; i += LINEAR_BATCH) {
        const result = await this.bb.sdk.plugins.callRpc({
          pluginId: "linear",
          method: "threadIssues",
          input: { threadIds: leadThreadIds.slice(i, i + LINEAR_BATCH) },
          outputSchema: bindingsSchema,
        });
        for (const [threadId, { binding }] of Object.entries(result.threads)) {
          if (!binding) continue;
          out.set(threadId, {
            key: binding.identifier,
            issueId: binding.issueId,
            title: binding.title,
            url: binding.url,
            stateName: binding.stateName,
            stateType: binding.tone ?? null,
          });
        }
      }
    } catch (error) {
      this.fail(`Linear bindings unavailable: ${String(error)}`);
      return new Map();
    }
    return out;
  }

  /** Looks up ticket keys the thread's Linear team can see; unknown keys are left out. */
  async resolve(keys: string[], ctx: TrackerContext): Promise<Map<string, TrackerRef>> {
    const out = new Map<string, TrackerRef>();
    if (!this.available || keys.length === 0) return out;
    try {
      const { issues } = await this.bb.sdk.plugins.callRpc({
        pluginId: "linear",
        method: "resolveIdentifiers",
        input: { identifiers: keys, threadId: ctx.threadId },
        outputSchema: resolvedSchema,
      });
      for (const issue of issues) {
        out.set(issue.identifier, {
          key: issue.identifier,
          issueId: issue.id || null,
          title: issue.title,
          url: issue.url ?? null,
          stateName: issue.stateName,
          stateType: issue.tone ?? null,
        });
      }
    } catch (error) {
      this.fail(`linear resolveIdentifiers: ${String(error)}`);
    }
    return out;
  }

  async issue(issueId: string): Promise<TrackerIssue | null> {
    if (!this.available) return null;
    try {
      const { result } = await this.bb.sdk.plugins.callRpc({
        pluginId: "linear",
        method: "issue",
        input: { id: issueId },
        outputSchema: issueSchema,
      });
      const detail = result.detail;
      if (!detail) return null;
      return {
        identifier: detail.identifier,
        title: detail.title,
        url: detail.url,
        stateName: detail.stateName,
        description: detail.description,
        blocks: detail.relations.blocks.map(({ identifier, title }) => ({ identifier, title })),
        related: detail.relations.related.map(({ identifier, title }) => ({ identifier, title })),
      };
    } catch (error) {
      this.fail(`linear issue ${issueId}: ${String(error)}`);
      return null;
    }
  }

  /** Whole key only: ABC-1 is not in abc-12. */
  matchesBranch(key: string, branch: string): boolean {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i").test(branch);
  }

  matchesPlanFile(key: string, fileName: string): boolean {
    return fileName.includes(`-${key.toLowerCase().replace(/-/g, "")}-`);
  }

  private fail(message: string): void {
    this.bb.log.warn(message);
    this.warning = message;
  }
}
