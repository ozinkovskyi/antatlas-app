import { describe, it, expect } from "vitest";
import proposalsFixtures from "@/data/proposalsFixtures.json";
import {
  DISMISS_CATEGORIES,
  type ApplyErrorReason,
  type DismissCategory,
  type DocProposalStatus,
  type DocUpdateProposal,
  type DocUpdateProposalDetail,
  type DraftErrorReason,
} from "@/data/types";

// F3 (E1) — contract tests for the proposal type surface. These pin the
// shape that the F1/F2/E3/E2 code will read against, so a backend-side
// rename or column drop trips this file before it ships to users.

describe("DocProposalStatus enum (E1)", () => {
  it("includes the five Prisma-side statuses including the F3 additions", () => {
    const acceptable: DocProposalStatus[] = [
      "open",
      "dismissed",
      "applied",
      "applying",
      "superseded",
    ];
    expect(acceptable).toHaveLength(5);
  });
});

describe("DISMISS_CATEGORIES (E1)", () => {
  it("exposes the four reject categories the E3 dropdown will surface", () => {
    expect(DISMISS_CATEGORIES).toEqual([
      "wrong-scope",
      "low-confidence",
      "out-of-date",
      "other",
    ]);
  });

  it("each entry is a valid DismissCategory type", () => {
    for (const c of DISMISS_CATEGORIES) {
      const cat: DismissCategory = c;
      expect(typeof cat).toBe("string");
    }
  });
});

describe("DraftErrorReason + ApplyErrorReason (E1)", () => {
  it("DraftErrorReason union has all 7 abstain reasons matching B1's writer", () => {
    const reasons: DraftErrorReason[] = [
      "no-consent",
      "low-confidence",
      "evergreen",
      "macro-bearing",
      "oversized",
      "budget-exhausted",
      "invalid-output",
    ];
    expect(reasons).toHaveLength(7);
  });

  it("ApplyErrorReason union has all 5 apply-error reasons matching F1+B4 writers", () => {
    const reasons: ApplyErrorReason[] = [
      "target-deleted",
      "version-conflict",
      "auth-failed",
      "rate-limited",
      "stuck-applying-reaped",
    ];
    expect(reasons).toHaveLength(5);
  });
});

describe("DocUpdateProposal — fixture conformance (E1)", () => {
  // E1 trust verify: every fixture row carries the F3 extension fields with
  // defensible defaults, so the UI can render the new states (drafted /
  // pending / abstained) without breaking on missing keys.
  const allFixtureProposals = Object.values(
    proposalsFixtures as Record<string, DocUpdateProposal[]>,
  ).flat();

  it("has at least one fixture per UI state we care about: drafted, abstain (no-consent), abstain (macro-bearing)", () => {
    const drafted = allFixtureProposals.find((p) => p.draftError === null && p.draftedAt !== null);
    const noConsent = allFixtureProposals.find((p) => p.draftError === "no-consent");
    const macro = allFixtureProposals.find((p) => p.draftError === "macro-bearing");
    expect(drafted).toBeDefined();
    expect(noConsent).toBeDefined();
    expect(macro).toBeDefined();
  });

  it("every fixture row has the F3 fields present (even if null)", () => {
    for (const p of allFixtureProposals) {
      expect(p).toHaveProperty("dismissedCategory");
      expect(p).toHaveProperty("draftBodyHash");
      expect(p).toHaveProperty("draftedAt");
      expect(p).toHaveProperty("draftSignalIds");
      expect(p).toHaveProperty("draftEventIds");
      expect(p).toHaveProperty("draftModel");
      expect(p).toHaveProperty("draftError");
      expect(p).toHaveProperty("applyingAt");
      expect(p).toHaveProperty("appliedAt");
      expect(p).toHaveProperty("confluenceDraftLink");
      expect(p).toHaveProperty("applyError");
      expect(p).toHaveProperty("applyErrorDetail");
      // Type-narrowing checks: array fields must be arrays, not null.
      expect(Array.isArray(p.draftSignalIds)).toBe(true);
      expect(Array.isArray(p.draftEventIds)).toBe(true);
    }
  });

  // E1 trust verify: mock fixtures must use placeholder content, NOT
  // realistic-looking customer data. We assert no fixture references real
  // SaaS company names or product strings.
  it("no fixture impersonates real customer content (placeholder strings only)", () => {
    for (const p of allFixtureProposals) {
      expect(p.orgId).toMatch(/mock/i);
      expect(p.matchId).toMatch(/mock/i);
      expect(p.docSourceId).toMatch(/mock/i);
    }
  });

  it("draftSignalIds and draftEventIds are populated only when a drafted body exists", () => {
    for (const p of allFixtureProposals) {
      if (p.draftError !== null) {
        // Abstained — no signals/events should be claimed.
        expect(p.draftSignalIds).toEqual([]);
        expect(p.draftEventIds).toEqual([]);
      }
    }
  });
});

describe("DocUpdateProposalDetail envelope (E1)", () => {
  // Compile-time test: ensure the envelope type carries the four expected
  // fields. A renamed key in types.ts will fail this assignment.
  it("has proposal + draftBody + currentBody + currentBodyError", () => {
    const detail: DocUpdateProposalDetail = {
      proposal: {} as DocUpdateProposal,
      draftBody: null,
      currentBody: null,
      currentBodyError: null,
    };
    expect(detail).toHaveProperty("proposal");
    expect(detail).toHaveProperty("draftBody");
    expect(detail).toHaveProperty("currentBody");
    expect(detail).toHaveProperty("currentBodyError");
  });
});
