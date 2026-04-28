import { describe, it, expect } from "vitest";
import { matchStatusToReviewState } from "@/lib/reviewState";

// N3 mapping contract: backend MatchStatus → frontend ReviewState.
// Any change here must stay in lockstep with the audit's review-state model:
// auto_linked / confirmed → reviewed (system-trusted or human-confirmed)
// rejected / deferred     → dismissed (explicit opt-out)
// needs_review / unmapped → needs_review (still on the queue)
describe("matchStatusToReviewState", () => {
  it("maps trusted statuses (auto_linked, confirmed) to reviewed", () => {
    expect(matchStatusToReviewState("auto_linked")).toBe("reviewed");
    expect(matchStatusToReviewState("confirmed")).toBe("reviewed");
  });

  it("maps opt-out statuses (rejected, deferred) to dismissed", () => {
    expect(matchStatusToReviewState("rejected")).toBe("dismissed");
    expect(matchStatusToReviewState("deferred")).toBe("dismissed");
  });

  it("maps queue statuses (needs_review, unmapped) to needs_review", () => {
    expect(matchStatusToReviewState("needs_review")).toBe("needs_review");
    expect(matchStatusToReviewState("unmapped")).toBe("needs_review");
  });
});
