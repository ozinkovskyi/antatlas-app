import type { FreshnessItem, MatchStatus } from "@/data/types";
import { computePriority } from "@/lib/freshness";

export type ReviewState = "needs_review" | "reviewed" | "dismissed";

export const REVIEW_STATE_DISPLAY: Record<ReviewState, string> = {
  needs_review: "Needs review",
  reviewed: "Reviewed",
  dismissed: "Dismissed",
};

// Backend MatchStatus → frontend ReviewState. The backend is the source of truth
// for any row with a DocCodeMatch; this function is the canonical mapping.
//
// auto_linked / confirmed → reviewed: the system or a human has accepted the link.
// rejected / deferred     → dismissed: the user has explicitly opted out of review.
// needs_review / unmapped → needs_review: still on the queue.
export function matchStatusToReviewState(status: MatchStatus): ReviewState {
  switch (status) {
    case "auto_linked":
    case "confirmed":
      return "reviewed";
    case "rejected":
    case "deferred":
      return "dismissed";
    case "needs_review":
    case "unmapped":
      return "needs_review";
  }
}

// ATL-028 close audit (2026-06-07) — the prior version of this function
// accepted a `stored: Record<string, ReviewState>` parameter sourced
// from a localStorage hook (`useReviewState`). A grep across the
// frontend tree found the hook's WRITER (`setItemState`) had ZERO
// consumers — production `stored` was always `{}`. The dead branch
// was deleted alongside the hook itself; behavior here is unchanged
// (production always hit one of the three branches below).
//
// Precedence: backend (matchStatus) on matched docs; `isAiGenerated`
// for unmatched AI drafts; otherwise computePriority's level.
export function deriveReviewState(
  item: Pick<FreshnessItem, "matchId" | "matchStatus" | "isAiGenerated" | "staleDays" | "status" | "commits">,
): ReviewState {
  if (item.matchId && item.matchStatus) {
    return matchStatusToReviewState(item.matchStatus);
  }
  if (item.isAiGenerated) {
    return "needs_review";
  }
  const { level } = computePriority(item as FreshnessItem);
  return level === "low" ? "reviewed" : "needs_review";
}
