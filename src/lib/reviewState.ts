import { useState, useCallback } from "react";
import type { FreshnessItem, MatchStatus } from "@/data/types";
import { computePriority } from "@/lib/freshness";

export type ReviewState = "needs_review" | "reviewed" | "dismissed";

// Items that have no DocCodeMatch row yet (matchId === null) keep using
// localStorage so the user can still triage them. As soon as the linking job
// creates a match, derivation switches to backend-driven via matchStatusToReviewState.
const STORAGE_KEY = "antatlas:review-state";

const REVIEW_CYCLE: ReviewState[] = ["needs_review", "reviewed", "dismissed"];

export function nextReviewState(current: ReviewState): ReviewState {
  const idx = REVIEW_CYCLE.indexOf(current);
  return REVIEW_CYCLE[(idx + 1) % REVIEW_CYCLE.length];
}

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

// Precedence for deriving a row's ReviewState. Backend MatchStatus wins whenever
// the item has a DocCodeMatch row — even if localStorage holds a stale value
// from before the link was created. See audit gap G4.
export function deriveReviewState(
  item: Pick<FreshnessItem, "matchId" | "matchStatus" | "isAiGenerated" | "staleDays" | "status">,
  stored: Record<string, ReviewState>,
  itemId: string,
): ReviewState {
  if (item.matchId && item.matchStatus) {
    return matchStatusToReviewState(item.matchStatus);
  }
  if (stored[itemId]) {
    return stored[itemId];
  }
  if (item.isAiGenerated) {
    return "needs_review";
  }
  const { level } = computePriority(item as FreshnessItem);
  return level === "low" ? "reviewed" : "needs_review";
}

export function useReviewState() {
  const [stored, setStored] = useState<Record<string, ReviewState>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const setItemState = useCallback((id: string, state: ReviewState) => {
    setStored((prev) => {
      const next = { ...prev, [id]: state };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* full */ }
      return next;
    });
  }, []);

  return { stored, setItemState };
}
