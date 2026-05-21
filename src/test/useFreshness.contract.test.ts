import { describe, it, expect, expectTypeOf } from "vitest";
import {
  toFreshnessItem,
  isPipelineActiveStage,
  computeConfluenceRefetchInterval,
  type ApiFreshnessItem,
  type CoverageGapKind,
  type UndocumentedService,
  type ConfluenceStatus,
} from "@/hooks/useFreshness";

const baseApiItem: ApiFreshnessItem = {
  id: "fs-1",
  pageId: "p-1",
  pageTitle: "API Reference",
  confluencePageId: "cf-1",
  score: "fresh",
  staleDays: 2,
  spaceKey: "API",
  spaceName: "API Reference",
  matchId: "match-1",
  matchStatus: "auto_linked",
  repoName: "acme/api",
  siteUrl: "https://acme.atlassian.net",
  docLastUpdatedAt: "2024-05-30T00:00:00.000Z",
  codeLastChangedAt: "2024-06-01T00:00:00.000Z",
  computedAt: "2024-06-02T00:00:00.000Z",
  isAiGenerated: false,
  isDraft: false,
  // S4.1 fields — dashboard-row surfacing.
  transitionedAt: null,
  matchConfidence: null,
  triggerSummary: null,
  topEvidence: { events: [], signals: [] },
};

describe("useFreshness contract: toFreshnessItem", () => {
  it("maps a fresh API item to status=green", () => {
    const ui = toFreshnessItem(baseApiItem);
    expect(ui.status).toBe("green");
    expect(ui.repo).toBe("acme/api");
    expect(ui.pageTitle).toBe("API Reference");
  });

  it("maps drifting → yellow and stale/dead → red", () => {
    expect(toFreshnessItem({ ...baseApiItem, score: "drifting" }).status).toBe("yellow");
    expect(toFreshnessItem({ ...baseApiItem, score: "stale" }).status).toBe("red");
    expect(toFreshnessItem({ ...baseApiItem, score: "dead" }).status).toBe("red");
  });

  it("overrides status with 'draft' when the page is a draft, regardless of score", () => {
    const ui = toFreshnessItem({ ...baseApiItem, isDraft: true, score: "fresh" });
    expect(ui.status).toBe("draft");
  });

  // S5 — the dashboard can never honestly display "Fresh" for a page that
  // has an unresolved DocUpdateProposal sitting in the Review queue.
  // Promote green → yellow so the two surfaces tell the same story.
  it("S5 — promotes green → yellow when hasOpenProposal is true", () => {
    const ui = toFreshnessItem({ ...baseApiItem, score: "fresh", hasOpenProposal: true });
    expect(ui.status).toBe("yellow");
  });

  it("S5 — leaves green unchanged when hasOpenProposal is false or absent", () => {
    expect(
      toFreshnessItem({ ...baseApiItem, score: "fresh", hasOpenProposal: false }).status,
    ).toBe("green");
    expect(toFreshnessItem({ ...baseApiItem, score: "fresh" }).status).toBe("green");
  });

  // The override only fires on the green → yellow edge. A yellow/red row
  // with an open proposal stays yellow/red (no double-promotion). A draft
  // row stays "draft" — operator is actively writing it; the badge already
  // says so and shouldn't be hijacked.
  it("S5 — does NOT downgrade yellow / red / draft when hasOpenProposal is true", () => {
    expect(
      toFreshnessItem({ ...baseApiItem, score: "drifting", hasOpenProposal: true }).status,
    ).toBe("yellow");
    expect(
      toFreshnessItem({ ...baseApiItem, score: "stale", hasOpenProposal: true }).status,
    ).toBe("red");
    expect(
      toFreshnessItem({ ...baseApiItem, score: "dead", hasOpenProposal: true }).status,
    ).toBe("red");
    expect(
      toFreshnessItem({ ...baseApiItem, isDraft: true, score: "fresh", hasOpenProposal: true }).status,
    ).toBe("draft");
  });

  it("renders an empty repo string when repoName is null (no trusted match)", () => {
    const ui = toFreshnessItem({ ...baseApiItem, repoName: null });
    expect(ui.repo).toBe("");
  });

  it("composes the Confluence URL from siteUrl + spaceKey + confluencePageId", () => {
    const ui = toFreshnessItem(baseApiItem);
    expect(ui.confluenceUrl).toBe(
      "https://acme.atlassian.net/wiki/spaces/API/pages/cf-1",
    );
  });

  it("returns an empty Confluence URL when siteUrl is missing", () => {
    const ui = toFreshnessItem({ ...baseApiItem, siteUrl: "" });
    expect(ui.confluenceUrl).toBe("");
  });

  it("propagates the isAiGenerated flag through the mapping", () => {
    const ui = toFreshnessItem({ ...baseApiItem, isAiGenerated: true });
    expect(ui.isAiGenerated).toBe(true);
  });

  it("propagates matchId through the mapping (load-bearing for evidence panel)", () => {
    expect(toFreshnessItem(baseApiItem).matchId).toBe("match-1");
    expect(toFreshnessItem({ ...baseApiItem, matchId: null }).matchId).toBeNull();
  });

  // N3: backend MatchStatus is the source of truth for review-state derivation.
  // The toFreshnessItem mapper must carry it through so FreshnessPage can apply
  // matchStatusToReviewState without a second round-trip.
  it("propagates matchStatus through the mapping (drives review-state derivation)", () => {
    expect(toFreshnessItem(baseApiItem).matchStatus).toBe("auto_linked");
    expect(toFreshnessItem({ ...baseApiItem, matchStatus: "needs_review" }).matchStatus).toBe("needs_review");
    expect(toFreshnessItem({ ...baseApiItem, matchStatus: null }).matchStatus).toBeNull();
  });

  it("falls back to staleDays=0 and empty timestamps when nullable fields are absent", () => {
    const ui = toFreshnessItem({
      ...baseApiItem,
      docLastUpdatedAt: null,
      codeLastChangedAt: null,
    });
    expect(ui.lastDocUpdate).toBe("");
    expect(ui.lastCodeChange).toBe("");
  });

  // S4.2 — new dashboard-row fields. The mapper passes them through unchanged
  // (no derivation on the frontend); the row component reads them directly.
  describe("S4.2 — dashboard surface fields", () => {
    it("propagates transitionedAt verbatim (drives the 'stale since' badge)", () => {
      const ts = "2026-05-10T12:00:00.000Z";
      expect(toFreshnessItem({ ...baseApiItem, transitionedAt: ts }).transitionedAt).toBe(ts);
    });

    it("transitionedAt is null when no transition has happened yet", () => {
      expect(toFreshnessItem({ ...baseApiItem, transitionedAt: null }).transitionedAt).toBeNull();
    });

    it("propagates matchConfidence (0-100 scale) for the chip", () => {
      expect(toFreshnessItem({ ...baseApiItem, matchConfidence: 62 }).matchConfidence).toBe(62);
      expect(toFreshnessItem({ ...baseApiItem, matchConfidence: 95 }).matchConfidence).toBe(95);
    });

    it("matchConfidence is null when no match attached", () => {
      expect(toFreshnessItem({ ...baseApiItem, matchConfidence: null }).matchConfidence).toBeNull();
    });

    it("propagates triggerSummary verbatim (server is the single source of wording)", () => {
      const summary = "endpoint_removed at GET /widgets (+2 more)";
      expect(toFreshnessItem({ ...baseApiItem, triggerSummary: summary }).triggerSummary).toBe(summary);
    });

    it("triggerSummary is null when there is no evidence", () => {
      expect(toFreshnessItem({ ...baseApiItem, triggerSummary: null }).triggerSummary).toBeNull();
    });

    it("propagates topEvidence wholesale (events + signals arrays for hover preview)", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "abc",
            commitHeadline: "feat: add /items",
            authorLogin: "alice",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "widgets",
          },
        ],
        signals: [{ id: "sig-1", changeType: "endpoint_removed", pointer: "GET /widgets" }],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.topEvidence).toEqual(topEvidence);
    });

    it("topEvidence falls back to empty arrays when the API omits the field (defensive)", () => {
      // Older API responses or test fixtures may not include topEvidence;
      // the mapper supplies a safe empty shape so the UI doesn't crash on
      // `.events.map(...)` etc.
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence: undefined as never });
      expect(ui.topEvidence).toEqual({ events: [], signals: [] });
    });
  });

  // Impact-2 — Impact column derives from `commits[]`. The mapper now
  // populates it from topEvidence.events so the column shows real types
  // + file count on the live dashboard (was always empty before).
  describe("Impact-2 — commits derived from topEvidence.events", () => {
    it("maps a single event into a CommitDetail with all fields populated", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "a1b2c3d",
            commitHeadline: "feat: rename /widgets → /items",
            authorLogin: "alice",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "api",
            repoFullName: "acme/api",
            filesChanged: ["src/api/items.ts", "src/api/widgets.ts"],
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits).toHaveLength(1);
      expect(ui.commits[0]).toEqual({
        sha: "a1b2c3d",
        message: "feat: rename /widgets → /items",
        author: "alice",
        date: "2026-05-09T00:00:00.000Z",
        filesChanged: ["src/api/items.ts", "src/api/widgets.ts"],
        url: "https://github.com/acme/api/commit/a1b2c3d",
        // P1.1 — commitKind defaults to null when the API row omits it.
        commitKind: null,
      });
    });

    it("commits is empty when topEvidence.events is empty", () => {
      expect(toFreshnessItem(baseApiItem).commits).toEqual([]);
    });

    // P1.1 — server-parsed commitKind propagates through the mapper.
    // Null/undefined on the API row maps to null on the UI side so
    // parseCommitType falls back to its regex.
    it("propagates commitKind from the API onto the mapped CommitDetail (P1.1)", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "a",
            commitHeadline: "feat: x",
            commitKind: "feat",
            authorLogin: "a",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "r",
            repoFullName: "o/r",
            filesChanged: [],
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits[0].commitKind).toBe("feat");
    });

    it("commitKind defaults to null when the API row omits it (legacy data path)", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "a",
            commitHeadline: "non-conventional",
            authorLogin: "a",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "r",
            repoFullName: "o/r",
            filesChanged: [],
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits[0].commitKind).toBeNull();
    });

    it("falls back to empty string for missing commitHeadline / authorLogin", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "abc",
            commitHeadline: null,
            authorLogin: null,
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "api",
            repoFullName: "acme/api",
            filesChanged: [],
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits[0]!.message).toBe("");
      expect(ui.commits[0]!.author).toBe("");
    });

    it("falls back to empty filesChanged array when the API omits the field (old payloads)", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "abc",
            commitHeadline: "feat: x",
            authorLogin: "a",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "api",
            // repoFullName + filesChanged absent
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits[0]!.filesChanged).toEqual([]);
      // No repoFullName → no URL we can build → empty string.
      expect(ui.commits[0]!.url).toBe("");
    });

    it("builds the GitHub commit URL when repoFullName + commitSha are present", () => {
      const topEvidence = {
        events: [
          {
            id: "evt-1",
            commitSha: "deadbeef",
            commitHeadline: "feat: y",
            authorLogin: "b",
            authoredAt: "2026-05-09T00:00:00.000Z",
            repoName: "api",
            repoFullName: "acme/api",
            filesChanged: [],
          },
        ],
        signals: [],
      };
      const ui = toFreshnessItem({ ...baseApiItem, topEvidence });
      expect(ui.commits[0]!.url).toBe("https://github.com/acme/api/commit/deadbeef");
    });
  });
});

// P3 — coverage-gaps roadmap (Phase 1). Pinning the type contract so a
// future phase that adds 'spec' / 'space' / 'service_node' kinds extends
// the union without surprising consumers, and a regression that drops
// the `kind` field from UndocumentedService surfaces here as a type
// error at compile time.
describe("CoverageGapKind discriminator (P3 roadmap)", () => {
  it("union enumerates every roadmap kind — extending it requires deliberate update", () => {
    expectTypeOf<CoverageGapKind>().toEqualTypeOf<
      "repo" | "spec" | "space" | "service_node"
    >();
  });

  it("UndocumentedService carries kind as a required field (forces backend + frontend to stay in sync)", () => {
    expectTypeOf<UndocumentedService>().toHaveProperty("kind").toEqualTypeOf<CoverageGapKind>();
  });

  it("UndocumentedService can be constructed with kind='repo' (Phase 1 default)", () => {
    const fixture: UndocumentedService = {
      kind: "repo",
      id: "r1",
      name: "billing",
      fullName: "acme/billing",
      language: "Go",
      serviceNodeId: null,
    };
    expect(fixture.kind).toBe("repo");
  });

  // ─── Phase 3 — `space` kind contract ───────────────────────────────

  it("UndocumentedService can be constructed with kind='space' + spaceKey + siteUrl", () => {
    const fixture: UndocumentedService = {
      kind: "space",
      id: "spc-1",
      name: "API Reference",
      fullName: "API · API Reference",
      language: null,
      serviceNodeId: null,
      spaceKey: "API",
      siteUrl: "https://acme.atlassian.net",
    };
    expect(fixture.kind).toBe("space");
    expect(fixture.spaceKey).toBe("API");
    expect(fixture.siteUrl).toBe("https://acme.atlassian.net");
  });

  it("spaceKey + siteUrl are OPTIONAL on the type — repo rows omit them entirely", () => {
    // The fields are typed as optional so repo rows don't need to carry
    // null space-specific data. A regression that makes them required
    // breaks every repo-row consumer.
    expectTypeOf<UndocumentedService>().toHaveProperty("spaceKey").toEqualTypeOf<string | null | undefined>();
    expectTypeOf<UndocumentedService>().toHaveProperty("siteUrl").toEqualTypeOf<string | null | undefined>();
  });
});

// Sprint item 5 — poll-interval predicate.
describe("isPipelineActiveStage", () => {
  it("returns true for every stage where a downstream BullMQ job is in flight", () => {
    expect(isPipelineActiveStage("ingesting")).toBe(true);
    expect(isPipelineActiveStage("linking")).toBe(true);
    expect(isPipelineActiveStage("computing")).toBe(true);
  });

  it("returns false for idle / done / undefined / null (no in-flight work)", () => {
    expect(isPipelineActiveStage("idle")).toBe(false);
    expect(isPipelineActiveStage("done")).toBe(false);
    expect(isPipelineActiveStage(undefined)).toBe(false);
    expect(isPipelineActiveStage(null)).toBe(false);
  });
});

// Sprint item 5 — the closure that TanStack Query receives as refetchInterval.
// The bug being guarded: prior to the fix, the interval was fixed at the hook
// call site and dropped to 5s the moment `syncStage` became "linking", even
// though the LLM matcher + freshness compute were still running. Now the
// interval is recomputed each tick from the latest query data.
describe("computeConfluenceRefetchInterval", () => {
  function makeQuery(status: Partial<ConfluenceStatus> | undefined) {
    return { state: { data: status as ConfluenceStatus | undefined } };
  }

  it("returns 1000ms when the backend reports syncStage='linking' (regression: was returning 5000ms)", () => {
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "linking" }))).toBe(1000);
  });

  it("returns 1000ms for every pipeline-active stage, regardless of caller idleIntervalMs", () => {
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "ingesting" }))).toBe(1000);
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "linking" }))).toBe(1000);
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "computing" }))).toBe(1000);
    expect(computeConfluenceRefetchInterval(60_000, makeQuery({ syncStage: "computing" }))).toBe(1000);
  });

  it("falls back to caller's idleIntervalMs when the stage is idle / done / missing", () => {
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "idle" }))).toBe(5000);
    expect(computeConfluenceRefetchInterval(5000, makeQuery({ syncStage: "done" }))).toBe(5000);
    expect(computeConfluenceRefetchInterval(5000, makeQuery(undefined))).toBe(5000);
    expect(computeConfluenceRefetchInterval(5000, makeQuery({}))).toBe(5000);
  });
});
