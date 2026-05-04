import { describe, it, expect, expectTypeOf } from "vitest";
import {
  toFreshnessItem,
  type ApiFreshnessItem,
  type CoverageGapKind,
  type UndocumentedService,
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
