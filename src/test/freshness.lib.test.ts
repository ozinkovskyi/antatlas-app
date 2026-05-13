import { describe, it, expect } from "vitest";
import { shortSha, summarizeImpact, parseCommitType, computePriority } from "@/lib/freshness";
import type { CommitDetail, FreshnessItem } from "@/data/types";

// Focused unit tests for the pure helpers in `lib/freshness.ts`. The
// table-level cell behavior is covered in FreshnessTable.test.tsx; this
// file pins the lower-level contracts so a refactor doesn't drift one
// while the other compensates.

describe("shortSha", () => {
  it("returns the first 7 hex characters", () => {
    expect(shortSha("d75e4090bacb64b1d692e158b991402a59901c0b")).toBe("d75e409");
  });

  it("returns the input unchanged when it's already ≤ 7 chars (defensive)", () => {
    expect(shortSha("abc")).toBe("abc");
    expect(shortSha("d75e409")).toBe("d75e409");
  });

  it("returns '' for empty input rather than throwing", () => {
    expect(shortSha("")).toBe("");
  });
});

describe("parseCommitType (used by Priority + Impact columns)", () => {
  it("recognises conventional-commit prefixes", () => {
    expect(parseCommitType("feat: add ping endpoint")).toBe("feat");
    expect(parseCommitType("fix(api): handle null")).toBe("fix");
    expect(parseCommitType("refactor: extract")).toBe("refactor");
  });

  it("classifies non-conventional messages as 'other' (the cc_api case)", () => {
    expect(parseCommitType("add /api/test/ping no-auth health endpoint")).toBe("other");
  });
});

describe("summarizeImpact (Impact column source of truth)", () => {
  function commit(over: Partial<CommitDetail> = {}): CommitDetail {
    return {
      sha: over.sha ?? "abc1234",
      message: over.message ?? "feat: x",
      author: over.author ?? "alice",
      date: over.date ?? "2026-05-13T00:00:00Z",
      filesChanged: over.filesChanged ?? [],
      url: over.url ?? "",
    };
  }

  it("returns zero counts on empty input", () => {
    expect(summarizeImpact([])).toEqual({ types: [], fileCount: 0, totalCommits: 0 });
  });

  it("counts file paths via set-union dedupe across commits", () => {
    const result = summarizeImpact([
      commit({ filesChanged: ["x.ts", "y.ts"] }),
      commit({ filesChanged: ["x.ts", "z.ts"] }), // x.ts dup
    ]);
    expect(result.fileCount).toBe(3); // not 4
    expect(result.totalCommits).toBe(2);
  });

  it("groups commits by parsed type", () => {
    const result = summarizeImpact([
      commit({ message: "feat: a" }),
      commit({ message: "feat: b" }),
      commit({ message: "fix: c" }),
    ]);
    const types = Object.fromEntries(result.types.map((t) => [t.type, t.count]));
    expect(types).toEqual({ feat: 2, fix: 1 });
  });

  it("sorts types by significance (feat > fix > refactor > others)", () => {
    const result = summarizeImpact([
      commit({ message: "chore: x" }),
      commit({ message: "fix: y" }),
      commit({ message: "feat: z" }),
    ]);
    // feat (sig 1) should come before fix (sig 2) before chore (sig 7).
    const order = result.types.map((t) => t.type);
    expect(order.indexOf("feat")).toBeLessThan(order.indexOf("fix"));
    expect(order.indexOf("fix")).toBeLessThan(order.indexOf("chore"));
  });
});

describe("computePriority (Priority column source of truth)", () => {
  function item(over: Partial<FreshnessItem> = {}): FreshnessItem {
    return {
      id: "fs-1",
      status: "yellow",
      pageTitle: "Test",
      space: "API",
      repo: "acme/api",
      staleDays: over.staleDays ?? 0,
      lastCodeChange: "",
      lastDocUpdate: "",
      confluenceUrl: "",
      commits: over.commits ?? [],
      isAiGenerated: false,
      matchId: null,
      matchStatus: null,
      transitionedAt: null,
      matchConfidence: null,
      triggerSummary: null,
      topEvidence: { events: [], signals: [] },
    };
  }

  it("returns 'low' with score=0 when staleDays is 0 (fresh)", () => {
    expect(computePriority(item())).toEqual({ level: "low", score: 0 });
  });

  it("falls back to staleDays × 0.5 when there are no commits to weight", () => {
    expect(computePriority(item({ staleDays: 30 }))).toEqual({ level: "low", score: 15 });
  });

  it("weights feat at 3× (catches the cc_api 'feat:' upgrade path)", () => {
    const c: CommitDetail = {
      sha: "a",
      message: "feat: x",
      author: "a",
      date: "2026-05-13T00:00:00Z",
      filesChanged: [],
      url: "",
    };
    // staleDays=36, 1 feat commit (weight 3) → score 108 → high
    expect(computePriority(item({ staleDays: 36, commits: [c] }))).toEqual({
      level: "high",
      score: 108,
    });
  });

  // The cc_api scenario: staleDays=36, 1 non-conventional commit ("add …").
  // parseCommitType → "other" → weight 1 → score 36 → medium. This is
  // the exact threshold case worth pinning so a tweak to the CHANGE_TYPE_WEIGHT
  // table for "other" surfaces.
  it("non-conventional 'add' commit gets weight=1 → medium at staleDays=36 (cc_api scenario)", () => {
    const c: CommitDetail = {
      sha: "d75e409",
      message: "add /api/test/ping no-auth health endpoint",
      author: "ozinkovskyi",
      date: "2026-05-13T14:59:13Z",
      filesChanged: ["routes/index.js", "routes/testRouter.js"],
      url: "",
    };
    expect(computePriority(item({ staleDays: 36, commits: [c] }))).toEqual({
      level: "medium",
      score: 36,
    });
  });

  it("staleDays=8 + non-conventional commit → low (cc_api Page 2 test scenario)", () => {
    const c: CommitDetail = {
      sha: "d75e409",
      message: "add /api/test/ping no-auth health endpoint",
      author: "ozinkovskyi",
      date: "2026-05-13T14:59:13Z",
      filesChanged: ["routes/index.js", "routes/testRouter.js"],
      url: "",
    };
    expect(computePriority(item({ staleDays: 8, commits: [c] }))).toEqual({
      level: "low",
      score: 8,
    });
  });

  it("crosses to critical at score ≥ 120", () => {
    // 40 days × 3 (feat) = 120 → critical.
    const c: CommitDetail = {
      sha: "a",
      message: "feat: x",
      author: "a",
      date: "2026-05-13T00:00:00Z",
      filesChanged: [],
      url: "",
    };
    expect(computePriority(item({ staleDays: 40, commits: [c] })).level).toBe("critical");
  });
});
