import { describe, it, expect } from "vitest";
import {
  shortSha,
  summarizeImpact,
  parseCommitType,
  computePriority,
  commitTypePillClasses,
  CHANGE_TYPE_LABEL,
} from "@/lib/freshness";
import type { CommitType } from "@/lib/freshness";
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

  // P1.2 — `build:` and `style:` are in the server's `CommitKind` vocabulary
  // but NOT in the client's `CommitType` union. Until P1.1 lands and the
  // client trusts the server's parsed kind, we map them to `"other"` so the
  // type contract is honest (no `build` slipping through `return raw as CommitType`).
  it("classifies 'build:' as 'other' (server has it; client union doesn't, P1.2)", () => {
    expect(parseCommitType("build: bundler update")).toBe("other");
  });

  it("classifies 'style:' as 'other' (server has it; client union doesn't, P1.2)", () => {
    expect(parseCommitType("style: formatting tweaks")).toBe("other");
  });

  // P1.1 — server-parsed commitKind wins when present. The server's
  // parser (parseCommitKind, @antatlas/shared) is more lenient than the
  // client's regex (it doesn't require trailing whitespace) and is the
  // source of truth post-P2.8. When the row carries commitKind, the
  // client trusts it and skips its own regex.
  it("prefers serverKind when provided, ignoring the message regex", () => {
    expect(parseCommitType("feat: misleading message", "fix")).toBe("fix");
    expect(parseCommitType("totally unconventional", "feat")).toBe("feat");
  });

  it("maps server-only kinds (revert/build/style) to 'other' on the client", () => {
    expect(parseCommitType("revert: undo a thing", "revert")).toBe("other");
    expect(parseCommitType("build: bundler update", "build")).toBe("other");
    expect(parseCommitType("style: formatting", "style")).toBe("other");
  });

  it("falls back to the regex when serverKind is null/undefined (legacy data path)", () => {
    expect(parseCommitType("feat: add ping", null)).toBe("feat");
    expect(parseCommitType("feat: add ping", undefined)).toBe("feat");
    expect(parseCommitType("non-conventional", null)).toBe("other");
  });

  it("handles uppercase serverKind by lowercasing internally", () => {
    expect(parseCommitType("anything", "FIX")).toBe("fix");
    expect(parseCommitType("anything", "Feat")).toBe("feat");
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
      // P1.1 — propagate server-provided kind. Optional in CommitDetail;
      // omitted if the caller doesn't set it, so the regex-fallback path
      // stays exercised by the older tests above.
      ...(over.commitKind !== undefined ? { commitKind: over.commitKind } : {}),
    };
  }

  it("returns zero counts on empty input", () => {
    expect(summarizeImpact([])).toEqual({
      types: [],
      fileCount: 0,
      totalCommits: 0,
      isLowImpact: false,
    });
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

  // P1.1 — when the API ships server-parsed commitKind, summarizeImpact
  // MUST honor it instead of re-parsing the message. Pins the 1st of
  // three call sites of parseCommitType so a refactor that forgets to
  // thread commitKind through the helper is caught.
  it("honors server-provided commitKind over the message regex (P1.1)", () => {
    // Two commits whose messages would parse to {feat, fix} via regex,
    // but the server tagged BOTH as fix. Expected: one entry {fix: 2}.
    const result = summarizeImpact([
      commit({ message: "feat: A", commitKind: "fix" }),
      commit({ sha: "def5678", message: "fix: B", commitKind: "fix" }),
    ]);
    expect(result.types).toEqual([{ type: "fix", count: 2 }]);
  });

  it("maps server-only kinds (revert/build/style) to 'other' in the types output", () => {
    // Server vocabulary the client union doesn't carry — must collapse
    // to "other" rather than slip through the type-cast.
    const result = summarizeImpact([
      commit({ message: "anything", commitKind: "revert" }),
    ]);
    expect(result.types).toEqual([{ type: "other", count: 1 }]);
  });
});

// P2.3 (2026-05-14) — multiplier downweight surfacing. The freshness
// algorithm already downweights commits in the LOW_IMPACT_TYPES set
// (server: `COMMIT_KIND_MULTIPLIER === 0.5`). The UI surfaces this so
// reviewers don't waste attention on rows the system already
// considered low-signal. Pin the contract here in case the multiplier
// table drifts or the helper signature changes.
describe("summarizeImpact — isLowImpact flag (P2.3)", () => {
  function commit(over: Partial<CommitDetail> = {}): CommitDetail {
    return {
      sha: over.sha ?? "abc1234",
      message: over.message ?? "feat: x",
      author: over.author ?? "alice",
      date: over.date ?? "2026-05-13T00:00:00Z",
      filesChanged: over.filesChanged ?? [],
      url: over.url ?? "",
      ...(over.commitKind !== undefined ? { commitKind: over.commitKind } : {}),
    };
  }

  it("isLowImpact=true when EVERY commit is a low-impact kind", () => {
    const result = summarizeImpact([
      commit({ message: "docs: x" }),
      commit({ message: "chore: y" }),
      commit({ message: "refactor: z" }),
      commit({ message: "ci: a" }),
      commit({ message: "test: b" }),
    ]);
    expect(result.isLowImpact).toBe(true);
  });

  it("isLowImpact=false when ANY commit is high-impact (feat blocks the flag)", () => {
    const result = summarizeImpact([
      commit({ message: "docs: x" }),
      commit({ message: "chore: y" }),
      commit({ message: "feat: blocks the flag" }), // single high-impact ruins it
    ]);
    expect(result.isLowImpact).toBe(false);
  });

  it("isLowImpact=false when ANY commit is high-impact (fix blocks the flag)", () => {
    const result = summarizeImpact([
      commit({ message: "docs: x" }),
      commit({ message: "fix: blocks" }),
    ]);
    expect(result.isLowImpact).toBe(false);
  });

  it("isLowImpact=false on empty input (nothing to downweight)", () => {
    // Returning true on empty would be technically vacuous-true but
    // pragmatically wrong — the badge "(low impact)" would render on
    // rows with zero commits.
    expect(summarizeImpact([]).isLowImpact).toBe(false);
  });

  it("isLowImpact=false when a commit is non-conventional → 'other' (high-impact)", () => {
    // Non-conventional → "other" which is NOT in LOW_IMPACT_TYPES. A
    // single unclassified commit prevents the row from being treated
    // as low-impact — matches the server's commitKindMultiplier=1.0
    // for unknown kinds.
    const result = summarizeImpact([
      commit({ message: "docs: x" }),
      commit({ message: "Merge pull request #99" }), // → "other"
    ]);
    expect(result.isLowImpact).toBe(false);
  });

  it("isLowImpact=true honors server-parsed commitKind over the message regex (P1.1 interaction)", () => {
    // Message would parse as "feat" via regex, but server tagged it as
    // "docs". The flag must use the server's verdict.
    const result = summarizeImpact([
      commit({ message: "feat: misleading", commitKind: "docs" }),
    ]);
    expect(result.isLowImpact).toBe(true);
  });

  it("LOW_IMPACT_TYPES is exactly the documented 0.5x set (no drift)", async () => {
    // Pin the set membership so a future "let's add 'fix' here" PR
    // surfaces explicitly. If the backend's multiplier table changes,
    // BOTH this set AND server's COMMIT_KIND_MULTIPLIER must move
    // together — there's no cross-package import to enforce sync today.
    const { LOW_IMPACT_TYPES } = await import("@/lib/freshness");
    expect([...LOW_IMPACT_TYPES].sort()).toEqual(
      ["chore", "ci", "docs", "refactor", "test"].sort(),
    );
  });
});

// P2.1 (2026-05-14) — impact-classification telemetry computation.
// The emit hook in useFreshness.ts is a thin shell over this pure
// helper; testing the helper exhaustively pins the metric contract
// (shape + dedupe key + NaN safety).
describe("computeImpactClassificationStats (P2.1)", () => {
  function item(commits: Array<{ message: string; commitKind?: string | null }>): FreshnessItem {
    return {
      id: "fs-x",
      status: "yellow",
      pageTitle: "T",
      space: "S",
      repoName: "r",
      ageInDays: 1,
      breakingChanges: 0,
      timeSinceLastReview: 1,
      stalenessScore: 1,
      priority: "low",
      lastDocUpdate: "2026-05-13T00:00:00Z",
      lastCodeChange: "2026-05-13T00:00:00Z",
      links: { confluence: "", repo: "" },
      commits: commits.map((c, i) => ({
        sha: `sha-${i}`,
        message: c.message,
        author: "alice",
        date: "2026-05-13T00:00:00Z",
        filesChanged: [],
        url: "",
        ...(c.commitKind !== undefined ? { commitKind: c.commitKind } : {}),
      })),
    };
  }

  it("returns zeros (NaN-safe) on empty input — backend metric pipelines reject NaN", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([]);
    expect(stats).toEqual({ totalCommits: 0, otherCount: 0, otherPct: 0 });
    expect(Number.isNaN(stats.otherPct)).toBe(false);
  });

  it("returns zeros when items have no commits (NaN-safe)", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([item([])]);
    expect(stats.totalCommits).toBe(0);
    expect(stats.otherPct).toBe(0);
  });

  it("otherPct=0 when EVERY commit is conventional", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([
      item([{ message: "feat: x" }, { message: "fix: y" }, { message: "docs: z" }]),
    ]);
    expect(stats.totalCommits).toBe(3);
    expect(stats.otherCount).toBe(0);
    expect(stats.otherPct).toBe(0);
  });

  it("otherPct=1 when EVERY commit is non-conventional", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([
      item([
        { message: "Merge pull request #1" },
        { message: "Update README" },
        { message: "WIP" },
      ]),
    ]);
    expect(stats.totalCommits).toBe(3);
    expect(stats.otherCount).toBe(3);
    expect(stats.otherPct).toBe(1);
  });

  it("otherPct is a fraction in (0, 1) for a mixed set", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([
      item([
        { message: "feat: ok" },
        { message: "Update stuff" }, // → other
        { message: "fix: bug" },
        { message: "another wip" }, // → other
      ]),
    ]);
    expect(stats.totalCommits).toBe(4);
    expect(stats.otherCount).toBe(2);
    expect(stats.otherPct).toBe(0.5);
  });

  it("aggregates across MULTIPLE rows", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    const stats = computeImpactClassificationStats([
      item([{ message: "feat: a" }]),
      item([{ message: "WIP" }, { message: "fix: b" }]),
      item([{ message: "Update" }]),
    ]);
    expect(stats.totalCommits).toBe(4);
    expect(stats.otherCount).toBe(2);
  });

  it("honors server commitKind over message regex (consistent with parseCommitType)", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    // Message would parse to "feat" but server says it's an unknown
    // (server-only) kind → "other" on the client.
    const stats = computeImpactClassificationStats([
      item([{ message: "feat: misleading", commitKind: "build" }]),
    ]);
    expect(stats.otherCount).toBe(1);
    expect(stats.otherPct).toBe(1);
  });

  it("triggers the >50% threshold the spec documents (sanity check)", async () => {
    const { computeImpactClassificationStats } = await import("@/lib/freshness");
    // 3 of 5 are non-conventional → 60% > 50% threshold from the spec.
    const stats = computeImpactClassificationStats([
      item([
        { message: "feat: a" },
        { message: "fix: b" },
        { message: "WIP 1" },
        { message: "WIP 2" },
        { message: "WIP 3" },
      ]),
    ]);
    expect(stats.otherPct).toBeGreaterThan(0.5);
  });
});

// The dedup helper backing useImpactClassificationTelemetry. Pure so
// React-context-dependent rendering is not needed to test it.
describe("nextImpactTelemetryKey (P2.1 dedup contract)", () => {
  it("returns null when totalCommits is zero (no meaningful ping)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 0, otherCount: 0, otherPct: 0 };
    expect(nextImpactTelemetryKey("org-1", stats, "")).toBeNull();
  });

  it("returns a new key on first call (prevKey empty)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 10, otherCount: 3, otherPct: 0.3 };
    expect(nextImpactTelemetryKey("org-1", stats, "")).toBe("org-1:10:3");
  });

  it("returns null when same orgId + same totals (idempotent re-render)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 10, otherCount: 3, otherPct: 0.3 };
    expect(nextImpactTelemetryKey("org-1", stats, "org-1:10:3")).toBeNull();
  });

  it("returns the new key when totals change (real data update)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 12, otherCount: 4, otherPct: 1 / 3 };
    expect(nextImpactTelemetryKey("org-1", stats, "org-1:10:3")).toBe("org-1:12:4");
  });

  it("returns the new key when orgId changes (multi-org dashboard switch)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 10, otherCount: 3, otherPct: 0.3 };
    expect(nextImpactTelemetryKey("org-2", stats, "org-1:10:3")).toBe("org-2:10:3");
  });

  it("the returned key, fed back as prevKey, yields null (idempotency round-trip)", async () => {
    const { nextImpactTelemetryKey } = await import("@/lib/freshness");
    const stats = { totalCommits: 7, otherCount: 2, otherPct: 2 / 7 };
    const k1 = nextImpactTelemetryKey("org-x", stats, "");
    expect(k1).not.toBeNull();
    expect(nextImpactTelemetryKey("org-x", stats, k1!)).toBeNull();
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

  // P1.1 — when the API ships server-parsed commitKind, computePriority
  // MUST use it for weight lookup instead of re-parsing the message.
  // This pins the 2nd of three call sites of parseCommitType.
  it("uses server-provided commitKind for weight (P1.1) — fix at 2.5×, not 3×", () => {
    // Message would regex-parse to feat (weight 3), but server says fix
    // (weight 2.5). At staleDays=40, score must be 40 × 2.5 = 100, NOT
    // 40 × 3 = 120. Lands in `high` (not `critical`).
    const c: CommitDetail = {
      sha: "a",
      message: "feat: misleading message",
      commitKind: "fix",
      author: "a",
      date: "2026-05-13T00:00:00Z",
      filesChanged: [],
      url: "",
    };
    expect(computePriority(item({ staleDays: 40, commits: [c] }))).toEqual({
      level: "high",
      score: 100,
    });
  });

  it("collapses server-only kinds (build/style/revert) to 'other' weight (1.0)", () => {
    // commitKind="build" maps to "other" on the client. CHANGE_TYPE_WEIGHT
    // for "other" is 1.0 → at staleDays=20, score = 20.
    const c: CommitDetail = {
      sha: "a",
      message: "anything",
      commitKind: "build",
      author: "a",
      date: "2026-05-13T00:00:00Z",
      filesChanged: [],
      url: "",
    };
    expect(computePriority(item({ staleDays: 20, commits: [c] }))).toEqual({
      level: "medium",
      score: 20,
    });
  });

  it("falls back to message regex when commitKind is null (legacy data path)", () => {
    // No commitKind on the row → uses the regex → "feat: x" → weight 3.
    // staleDays=4 keeps the score below the medium threshold (15) so
    // this test pins both "fallback works" AND "level is correctly low".
    const c: CommitDetail = {
      sha: "a",
      message: "feat: x",
      commitKind: null,
      author: "a",
      date: "2026-05-13T00:00:00Z",
      filesChanged: [],
      url: "",
    };
    expect(computePriority(item({ staleDays: 4, commits: [c] }))).toEqual({
      level: "low",
      score: 12,
    });
  });
});

// Pinned-tier tests for the Impact-column pill helper. The component-level
// tests in FreshnessTable.test.tsx exercise this through render output; the
// tests below pin every CommitType variant directly so a refactor that
// moves, say, `perf` from the neutral tier into quiet is caught at the
// helper level, not via component re-rendering.
describe("commitTypePillClasses (Impact-2 pill helper)", () => {
  it("returns accent (primary) classes for 'feat'", () => {
    const cls = commitTypePillClasses("feat");
    expect(cls).toMatch(/border-accent\/40/);
    expect(cls).toMatch(/bg-accent\/10/);
    expect(cls).toMatch(/text-accent\b/);
  });

  it("returns warning classes for 'fix'", () => {
    const cls = commitTypePillClasses("fix");
    expect(cls).toMatch(/border-warning\/40/);
    expect(cls).toMatch(/bg-warning\/10/);
    expect(cls).toMatch(/text-warning-foreground/);
  });

  // Neutral tier: visible but not warning-loud. Used for code-shape
  // changes (refactor) and perf-only changes that don't add or remove
  // features. Both share styling intentionally.
  it.each(["refactor", "perf"] as const)(
    "returns neutral (surface-subtle) classes for '%s'",
    (type) => {
      const cls = commitTypePillClasses(type);
      expect(cls).toMatch(/border-border\b/);
      expect(cls).toMatch(/bg-surface-subtle/);
      expect(cls).toMatch(/text-text-secondary/);
    },
  );

  // Quiet tier: docs/chore/ci/test/other. The reviewer typically does NOT
  // need to inspect the doc when only these types appear, so they sit
  // visually below the threshold. All share the muted styling.
  it.each(["docs", "chore", "ci", "test", "other"] as const)(
    "returns quiet (muted) classes for '%s'",
    (type) => {
      const cls = commitTypePillClasses(type);
      expect(cls).toMatch(/border-muted-foreground\/15/);
      expect(cls).toMatch(/bg-muted\/30/);
      expect(cls).toMatch(/text-muted-foreground/);
    },
  );

  it("falls back to quiet (muted) on an unknown future type via the default branch", () => {
    // The CommitType union is closed today, but the switch's `default:`
    // branch is what protects us if someone adds a new variant to the
    // union without updating this helper. Pin the fallback.
    const cls = commitTypePillClasses("style" as unknown as CommitType);
    expect(cls).toMatch(/bg-muted\/30/);
    expect(cls).toMatch(/text-muted-foreground/);
  });
});

// P1.3 — the exported CHANGE_TYPE_LABEL is the single source of truth
// for human-readable pill tooltips + aria-labels. The Record<CommitType,
// string> type already enforces presence at compile time, but a refactor
// could ship empty strings or accidentally remove keys after a CommitType
// widening. Pin every variant has a non-empty, non-whitespace label.
describe("CHANGE_TYPE_LABEL (Impact-2 tooltip source)", () => {
  // Mirror the runtime CommitType vocabulary. If the union widens, add
  // the new variant here AND in CHANGE_TYPE_LABEL — this test catches
  // the latter half if forgotten.
  const ALL_TYPES: readonly CommitType[] = [
    "feat",
    "fix",
    "refactor",
    "perf",
    "docs",
    "chore",
    "ci",
    "test",
    "other",
  ];

  it.each(ALL_TYPES)("has a non-empty label for '%s'", (type) => {
    const label = CHANGE_TYPE_LABEL[type];
    expect(typeof label).toBe("string");
    expect(label.trim().length).toBeGreaterThan(0);
  });

  it("does not return undefined for any CommitType variant", () => {
    // Defensive: catches a refactor that converts the Record to an
    // object literal missing an entry without TS exhaustiveness.
    for (const type of ALL_TYPES) {
      expect(CHANGE_TYPE_LABEL[type]).toBeDefined();
    }
  });
});
