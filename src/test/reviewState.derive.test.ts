import { describe, it, expect } from "vitest";
import { deriveReviewState } from "@/lib/reviewState";
import type { FreshnessItem } from "@/data/types";

// G4: backend MatchStatus must always win for matched rows. The audit
// flagged this as a coverage gap because FreshnessPage's reconciliation
// logic ran without a regression test, so a future refactor could
// silently swap the precedence and leave the dashboard showing the
// wrong tag for a row the backend already auto-linked.
//
// ATL-028 close (2026-06-07) — `deriveReviewState` previously accepted
// a `stored` Record sourced from a `useReviewState` hook that read /
// wrote localStorage. The writer had ZERO consumers in the codebase
// (production `stored` was always `{}`), so the localStorage branch
// was dead. The hook + branch + parameters were deleted. Tests below
// are rewritten to match the new single-parameter signature and now
// guard the actual production behavior, not the speculative path.

const baseItem: FreshnessItem = {
  id: "fs-1",
  status: "green",
  pageTitle: "API Reference",
  space: "API",
  repo: "acme/api",
  staleDays: 2,
  lastCodeChange: "",
  lastDocUpdate: "",
  confluenceUrl: "",
  commits: [],
  matchId: null,
  matchStatus: null,
};

describe("deriveReviewState — backend wins on matched rows (G4)", () => {
  it("matchStatus auto_linked → reviewed", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "auto_linked" };
    expect(deriveReviewState(item)).toBe("reviewed");
  });

  it("matchStatus confirmed → reviewed", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "confirmed" };
    expect(deriveReviewState(item)).toBe("reviewed");
  });

  it("matchStatus rejected → dismissed", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "rejected" };
    expect(deriveReviewState(item)).toBe("dismissed");
  });

  it("matchStatus deferred → dismissed", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "deferred" };
    expect(deriveReviewState(item)).toBe("dismissed");
  });

  it("matchStatus needs_review → needs_review", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "needs_review" };
    expect(deriveReviewState(item)).toBe("needs_review");
  });

  it("matchStatus unmapped → needs_review", () => {
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "unmapped" };
    expect(deriveReviewState(item)).toBe("needs_review");
  });
});

describe("deriveReviewState — unmatched fallbacks", () => {
  it("AI-generated drafts default to needs_review", () => {
    const item: FreshnessItem = {
      ...baseItem,
      isAiGenerated: true,
      matchId: null,
      matchStatus: null,
    };
    expect(deriveReviewState(item)).toBe("needs_review");
  });

  it("low-priority unmatched item defaults to reviewed (computePriority low → reviewed)", () => {
    const item: FreshnessItem = {
      ...baseItem,
      staleDays: 0,
      commits: [],
      matchId: null,
      matchStatus: null,
    };
    expect(deriveReviewState(item)).toBe("reviewed");
  });

  it("non-low-priority unmatched item defaults to needs_review", () => {
    // 30d × heavy commit weights → score ≥ 40 (high) → fallback flips
    // to needs_review per the computePriority branch.
    const item: FreshnessItem = {
      ...baseItem,
      staleDays: 30,
      commits: [
        { sha: "a", message: "feat: X", author: "alice", date: "", filesChanged: [], url: "" },
        { sha: "b", message: "fix: Y", author: "bob", date: "", filesChanged: [], url: "" },
        { sha: "c", message: "feat: Z", author: "carol", date: "", filesChanged: [], url: "" },
      ],
      matchId: null,
      matchStatus: null,
    };
    expect(deriveReviewState(item)).toBe("needs_review");
  });

  it("matchId set but matchStatus null falls through to fallback (transient state)", () => {
    // A row with a freshly-created DocCodeMatch row whose status the
    // ingest chain hasn't computed yet — treat as unmatched. The
    // fallback is `computePriority`-based: this row is low-priority
    // (small staleDays, no commits), so the fallback returns
    // "reviewed". This is the SAME branch as a wholly unmatched item.
    const item: FreshnessItem = {
      ...baseItem,
      matchId: "match-1",
      matchStatus: null,
    };
    expect(deriveReviewState(item)).toBe("reviewed");
  });
});
