import { describe, it, expect } from "vitest";
import { deriveReviewState, type ReviewState } from "@/lib/reviewState";
import type { FreshnessItem } from "@/data/types";

// G4: backend MatchStatus must always win over a stale localStorage entry once
// a DocCodeMatch row exists. The audit flagged this as a coverage gap because
// FreshnessPage's reconciliation logic ran without a regression test, so a
// future refactor could silently swap the precedence and leave the dashboard
// showing the user's old "needs_review" tag for a row the backend already
// auto-linked.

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

describe("deriveReviewState — backend wins (G4)", () => {
  it("backend matchStatus overrides a stale localStorage entry when both exist", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "needs_review" };
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "auto_linked" };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("reviewed");
  });

  it("backend wins for confirmed → reviewed even if localStorage says dismissed", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "dismissed" };
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "confirmed" };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("reviewed");
  });

  it("backend wins for rejected → dismissed even if localStorage says reviewed", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "reviewed" };
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "rejected" };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("dismissed");
  });

  it("backend wins for needs_review even if localStorage was set to reviewed", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "reviewed" };
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: "needs_review" };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("needs_review");
  });

  it("falls back to localStorage only when matchId is null (no DocCodeMatch yet)", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "dismissed" };
    const item: FreshnessItem = { ...baseItem, matchId: null, matchStatus: null };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("dismissed");
  });

  it("falls back to localStorage when matchId exists but matchStatus is null (transient state)", () => {
    const stored: Record<string, ReviewState> = { "fs-1": "reviewed" };
    const item: FreshnessItem = { ...baseItem, matchId: "match-1", matchStatus: null };
    expect(deriveReviewState(item, stored, "fs-1")).toBe("reviewed");
  });

  it("AI-generated drafts default to needs_review when no match and no localStorage", () => {
    const item: FreshnessItem = { ...baseItem, isAiGenerated: true, matchId: null, matchStatus: null };
    expect(deriveReviewState(item, {}, "fs-1")).toBe("needs_review");
  });

  it("low-priority unmatched item with no localStorage defaults to reviewed", () => {
    const item: FreshnessItem = { ...baseItem, staleDays: 0, commits: [], matchId: null, matchStatus: null };
    expect(deriveReviewState(item, {}, "fs-1")).toBe("reviewed");
  });
});
