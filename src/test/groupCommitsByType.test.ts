import { describe, it, expect } from "vitest";
import { groupCommitsByType } from "@/components/dashboard/DetailPanel";
import type { CommitDetail } from "@/data/types";

// Thorough coverage for `groupCommitsByType` — the third of three call
// sites that consume `parseCommitType(message, commitKind)` after P1.1.
//
// `summarizeImpact` and `computePriority` are tested in `freshness.lib.test.ts`.
// This file pins the DetailPanel's accordion-grouping path: empty input,
// type collation, significance ordering, and the server-wins / server-only
// / null-commitKind branches introduced by P1.1.
//
// The function is a pure (data in → data out) helper; no React state, no
// rendering required.

function commit(over: Partial<CommitDetail> = {}): CommitDetail {
  return {
    sha: over.sha ?? "abc1234",
    message: over.message ?? "feat: default",
    author: over.author ?? "alice",
    date: over.date ?? "2026-05-13T00:00:00Z",
    filesChanged: over.filesChanged ?? [],
    url: over.url ?? "",
    // Spread last so `over.commitKind` (including explicit null) wins.
    ...(over.commitKind !== undefined ? { commitKind: over.commitKind } : {}),
  };
}

describe("groupCommitsByType — basic shape", () => {
  it("returns an empty array for empty input", () => {
    expect(groupCommitsByType([])).toEqual([]);
  });

  it("returns one group per distinct type", () => {
    const groups = groupCommitsByType([
      commit({ message: "feat: A" }),
      commit({ sha: "b", message: "fix: B" }),
      commit({ sha: "c", message: "chore: C" }),
    ]);
    expect(groups).toHaveLength(3);
    expect(groups.map((g) => g.type)).toEqual(
      expect.arrayContaining(["feat", "fix", "chore"]),
    );
  });

  it("collates multiple commits of the same type into one group", () => {
    const groups = groupCommitsByType([
      commit({ sha: "a", message: "feat: A" }),
      commit({ sha: "b", message: "feat: B" }),
      commit({ sha: "c", message: "feat: C" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("feat");
    expect(groups[0]!.commits).toHaveLength(3);
    expect(groups[0]!.commits.map((c) => c.sha)).toEqual(["a", "b", "c"]);
  });

  it("attaches the heading + action copy from CHANGE_GROUP_CONFIG to each group", () => {
    const [group] = groupCommitsByType([commit({ message: "feat: ping" })]);
    // Heading + action are surfaced for the accordion render. Don't pin
    // the exact strings (those belong to the DetailPanel test); pin that
    // they're present + non-empty.
    expect(group!.heading.length).toBeGreaterThan(0);
    expect(group!.action.length).toBeGreaterThan(0);
  });
});

describe("groupCommitsByType — significance ordering", () => {
  // Significance per TYPE_SIGNIFICANCE in lib/freshness.ts:
  //   feat=0, fix=1, refactor=2, perf=3, test=4, other=5, chore=6, ci=7, docs=9.
  // Higher-significance types render first in the accordion.

  it("sorts feat before fix", () => {
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "fix: bug" }),
      commit({ sha: "2", message: "feat: thing" }),
    ]);
    expect(groups.map((g) => g.type)).toEqual(["feat", "fix"]);
  });

  it("sorts fix before chore (significance 1 < 6)", () => {
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "chore: deps" }),
      commit({ sha: "2", message: "fix: bug" }),
    ]);
    expect(groups.map((g) => g.type)).toEqual(["fix", "chore"]);
  });

  it("sorts a mixed bag end-to-end (feat, fix, refactor, chore, docs)", () => {
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "docs: readme" }),
      commit({ sha: "2", message: "chore: bump" }),
      commit({ sha: "3", message: "refactor: extract" }),
      commit({ sha: "4", message: "fix: handle null" }),
      commit({ sha: "5", message: "feat: add ping" }),
    ]);
    expect(groups.map((g) => g.type)).toEqual([
      "feat",
      "fix",
      "refactor",
      "chore",
      "docs",
    ]);
  });
});

describe("groupCommitsByType — P1.1 commitKind handling (the 3rd call site)", () => {
  // The whole point of P1.1 is that the server's parsed `commitKind` wins
  // over the client's regex re-parse of `message`. These tests pin the
  // wiring through the third call site. A refactor that broke the
  // commitKind propagation here (e.g., calling `parseCommitType(c.message)`
  // without the 2nd arg) would not be caught at the helper layer alone;
  // these tests close that gap.

  it("uses commitKind when present, overriding the message regex", () => {
    // Message would regex-parse to feat; server says fix. Group lands in fix.
    const groups = groupCommitsByType([
      commit({ message: "feat: misleading message", commitKind: "fix" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("fix");
  });

  it("collates commits across divergent messages when commitKind agrees", () => {
    // Server tags everything as fix despite the messages — one group.
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "feat: A", commitKind: "fix" }),
      commit({ sha: "2", message: "anything", commitKind: "fix" }),
      commit({ sha: "3", message: "chore: C", commitKind: "fix" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("fix");
    expect(groups[0]!.commits).toHaveLength(3);
  });

  it("maps server-only kinds (revert/build/style) to 'other'", () => {
    // The server's CommitKind vocabulary is wider than the client's
    // CommitType union. These three must collapse to 'other' rather
    // than slip through the type-cast.
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "rolled back x", commitKind: "revert" }),
      commit({ sha: "2", message: "bundler update", commitKind: "build" }),
      commit({ sha: "3", message: "formatting tweaks", commitKind: "style" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("other");
    expect(groups[0]!.commits).toHaveLength(3);
  });

  it("falls back to the message regex when commitKind is null (legacy data path)", () => {
    // Pre-P2.8 rows lack commitKind. The accordion must still group them
    // correctly by message-regex fallback so legacy data isn't a dead end.
    const groups = groupCommitsByType([
      commit({ sha: "1", message: "feat: legacy A", commitKind: null }),
      commit({ sha: "2", message: "fix: legacy B", commitKind: null }),
    ]);
    expect(groups.map((g) => g.type)).toEqual(["feat", "fix"]);
  });

  it("falls back to the message regex when commitKind is undefined (mock data path)", () => {
    // Mock fixtures and any pre-P1.1 client still produce CommitDetail
    // objects without a `commitKind` key. Exercises the strict-undefined
    // path through the helper.
    const groups = groupCommitsByType([
      commit({ message: "feat: x" }),  // no commitKind override
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("feat");
  });

  it("non-conventional message + null commitKind → 'other' group", () => {
    // Both classifiers say "not a conventional commit" — must land in
    // the catch-all 'other' bucket so the accordion still has a place
    // to surface the commit.
    const groups = groupCommitsByType([
      commit({ message: "Merge pull request #99 from feature/x", commitKind: null }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("other");
  });

  it("preserves original commit objects unchanged inside groups", () => {
    // No accidental mutation: the input CommitDetail must appear
    // byte-for-byte in `group.commits`. Catches a refactor that
    // remaps or copies fields incorrectly.
    const original: CommitDetail = commit({
      sha: "specific-sha",
      message: "feat: x",
      commitKind: "feat",
      filesChanged: ["src/a.ts", "src/b.ts"],
      url: "https://github.com/o/r/commit/specific-sha",
    });
    const groups = groupCommitsByType([original]);
    expect(groups[0]!.commits[0]).toBe(original);  // identity, not just shape
  });

  it("uppercase serverKind is normalised (matches parseCommitType behavior)", () => {
    // The server stores lowercase, but defensive: if a 'FIX' ever slipped
    // through, the helper should still classify correctly. Pins the
    // case-insensitive contract documented in parseCommitType.
    const groups = groupCommitsByType([
      commit({ message: "anything", commitKind: "FIX" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.type).toBe("fix");
  });
});
