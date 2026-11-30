// Reads Code Review Workspace over its RPC. Its contract is not
// published, so parse only the fields we use and treat any failure as
// "no data" rather than failing the board.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Review, ReviewState } from "./contract";

const sentSchema = z.object({ at: z.number() }).passthrough().nullable().optional().catch(null);

const reviewSchema = z.object({
  targetKey: z.string(),
  kind: z.string().nullable().optional().catch(null),
  gitRef: z.string().nullable().catch(null),
  sourceThreadId: z.string().nullable().catch(null),
  sourceThreadAt: z.number().nullable().optional().catch(null),
  userArchivedAt: z.number().nullable().catch(null),
  turnGroup: z.string().nullable().optional().catch(null),
  approvalSent: sentSchema,
  sent: sentSchema,
  createdAt: z.number().nullable().catch(null),
  turn: z.object({ label: z.string().nullable().catch(null) }).nullable().catch(null),
});

/**
 * Where a round stands for the user. A local round (`bb review <ref>`) always
 * reads "Ready" in Code Review Workspace, so what he sent back to the agent
 * after the round opened decides it; a PR round follows its turn group.
 */
export function reviewState(review: z.infer<typeof reviewSchema>): ReviewState {
  if (review.userArchivedAt != null || review.turnGroup === "archive") return "archived";
  const opened = review.sourceThreadAt ?? review.createdAt ?? 0;
  const approvedAt = review.approvalSent?.at ?? null;
  const commentedAt = review.sent?.at ?? null;
  if (approvedAt !== null && approvedAt >= opened && approvedAt >= (commentedAt ?? 0)) return "approved";
  if (commentedAt !== null && commentedAt >= opened) return "with-agent";
  if (review.kind !== "ref" && review.turnGroup) {
    if (review.turnGroup === "reviewed") return "approved";
    if (review.turnGroup === "waiting") return "with-agent";
  }
  return "needs-review";
}

// Rows are parsed one by one so one odd review cannot hide the rest.
const reviewsSchema = z.object({ reviews: z.array(z.unknown()) });

/** Code Review Workspace reviews opened from any of these threads. */
export async function reviewsForThreads(
  bb: BbPluginApi,
  threadIds: string[],
): Promise<Review[]> {
  if (threadIds.length === 0) return [];
  try {
    const { reviews } = await bb.sdk.plugins.callRpc({
      pluginId: "code-review-workspace",
      method: "listReviews",
      input: null,
      outputSchema: reviewsSchema,
    });
    const wanted = new Set(threadIds);
    return reviews
      .flatMap((raw) => {
        const parsed = reviewSchema.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      })
      .filter((review) => review.sourceThreadId && wanted.has(review.sourceThreadId))
      .map((review) => ({
        targetKey: review.targetKey,
        gitRef: review.gitRef,
        label: review.turn?.label ?? null,
        state: reviewState(review),
        threadId: review.sourceThreadId!,
        createdAt: review.createdAt,
        sentAt: Math.max(review.sent?.at ?? 0, review.approvalSent?.at ?? 0) || null,
      }))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  } catch (error) {
    bb.log.warn(`code-review-workspace listReviews: ${String(error)}`);
    return [];
  }
}
