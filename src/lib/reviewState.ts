import { useState, useCallback } from "react";

export type ReviewState = "needs_review" | "reviewed" | "dismissed";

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
