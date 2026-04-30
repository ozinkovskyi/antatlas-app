import { describe, it, expect } from "vitest";
import { toFreshnessItem, type ApiFreshnessItem } from "@/hooks/useFreshness";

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
  relatedCommits: [],
  ownerTeams: [],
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

  it("hydrates commits[] from relatedCommits (unblocks Impact, Team owner, Priority)", () => {
    const ui = toFreshnessItem({
      ...baseApiItem,
      relatedCommits: [
        {
          sha: "abc123",
          message: "feat: add auth middleware",
          author: "alice",
          date: "2024-05-31T00:00:00.000Z",
          repoName: "acme/api",
        },
        {
          sha: "def456",
          message: "fix: token refresh bug",
          author: "bob",
          date: "2024-06-01T00:00:00.000Z",
          repoName: "acme/api",
        },
      ],
    });
    expect(ui.commits).toHaveLength(2);
    expect(ui.commits[0].sha).toBe("abc123");
    expect(ui.commits[0].message).toBe("feat: add auth middleware");
    expect(ui.commits[0].author).toBe("alice");
    expect(ui.commits[1].sha).toBe("def456");
  });

  it("returns empty commits[] when relatedCommits is empty", () => {
    expect(toFreshnessItem(baseApiItem).commits).toEqual([]);
  });

  // B-2 — ownerTeams comes from the API (CODEOWNERS-derived). The frontend must NOT
  // synthesize team names from commit authors; surfacing the five-name fixture in
  // production was the trust-burn risk this guards against.
  it("propagates ownerTeams verbatim from the API (no commit-author fallback)", () => {
    expect(toFreshnessItem(baseApiItem).ownerTeams).toEqual([]);
    const ui = toFreshnessItem({ ...baseApiItem, ownerTeams: ["@acme/platform", "@acme/auth"] });
    expect(ui.ownerTeams).toEqual(["@acme/platform", "@acme/auth"]);
  });

  it("propagates codeownersStatus through the mapping", () => {
    expect(toFreshnessItem(baseApiItem).codeownersStatus).toBeUndefined();
    expect(toFreshnessItem({ ...baseApiItem, codeownersStatus: "covered" }).codeownersStatus).toBe("covered");
    expect(toFreshnessItem({ ...baseApiItem, codeownersStatus: "no_match" }).codeownersStatus).toBe("no_match");
    expect(toFreshnessItem({ ...baseApiItem, codeownersStatus: "no_codeowners_file" }).codeownersStatus).toBe("no_codeowners_file");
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
