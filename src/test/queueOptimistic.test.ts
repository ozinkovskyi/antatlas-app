import { describe, it, expect } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  predictNextStatus,
  tabFilterFor,
  applySummaryDelta,
  optimisticPatchOnMutate,
  rollbackOptimistic,
} from "@/hooks/queueOptimistic";
import type { ReviewQueuePage, ReviewQueueItem, QueueSummary } from "@/hooks/useMatchEvidence";

const baseItem: ReviewQueueItem = {
  matchId: "m-1",
  status: "needs_review",
  score: 65,
  decidedAt: "2026-04-20T12:00:00.000Z",
  updatedAt: "2026-04-20T12:00:00.000Z",
  docSource: { id: "ds-1", title: "Payments API", url: null, provider: "confluence" },
  target: { kind: "repo", id: "repo-1", name: "acme/api", url: null },
  signalCount: 1,
  topSignalType: "repo_url",
};

function pageOf(items: ReviewQueueItem[], total = items.length): ReviewQueuePage {
  return { items, total, page: 1, pageSize: 50, hasMore: false };
}

const baseSummary: QueueSummary = {
  actionRequired: 5,
  buckets: { needs_review: 3, unmapped: 2, rejected: 1, deferred: 1 },
  trusted: { auto_linked: 4, confirmed: 2 },
};

describe("predictNextStatus", () => {
  it("approve → confirmed (mirrors approveMatch in shared)", () => {
    expect(predictNextStatus("approve")).toBe("confirmed");
  });

  it("reject → rejected", () => {
    expect(predictNextStatus("reject")).toBe("rejected");
  });

  it("defer → deferred", () => {
    expect(predictNextStatus("defer")).toBe("deferred");
  });
});

describe("tabFilterFor", () => {
  it("open aggregates needs_review + unmapped", () => {
    const f = tabFilterFor("open");
    expect(f.has("needs_review")).toBe(true);
    expect(f.has("unmapped")).toBe(true);
    expect(f.has("confirmed")).toBe(false);
  });

  it("trusted aggregates auto_linked + confirmed", () => {
    const f = tabFilterFor("trusted");
    expect(f.has("auto_linked")).toBe(true);
    expect(f.has("confirmed")).toBe(true);
    expect(f.has("needs_review")).toBe(false);
  });

  it("archive aggregates rejected + deferred", () => {
    const f = tabFilterFor("archive");
    expect(f.has("rejected")).toBe(true);
    expect(f.has("deferred")).toBe(true);
  });

  it("a raw enum tab resolves to a singleton", () => {
    const f = tabFilterFor("auto_linked");
    expect(f.size).toBe(1);
    expect(f.has("auto_linked")).toBe(true);
  });
});

describe("applySummaryDelta", () => {
  it("needs_review → confirmed moves the count from buckets to trusted", () => {
    const next = applySummaryDelta(baseSummary, "needs_review", "confirmed");
    expect(next.buckets.needs_review).toBe(2);
    expect(next.trusted.confirmed).toBe(3);
    // actionRequired = needs_review + unmapped → 2 + 2 = 4
    expect(next.actionRequired).toBe(4);
  });

  it("auto_linked → confirmed shifts inside trusted (Trusted total unchanged)", () => {
    const next = applySummaryDelta(baseSummary, "auto_linked", "confirmed");
    expect(next.trusted.auto_linked).toBe(3);
    expect(next.trusted.confirmed).toBe(3);
    expect(next.actionRequired).toBe(5); // unchanged — neither side touches buckets
  });

  it("needs_review → rejected updates archive bucket and trims actionRequired", () => {
    const next = applySummaryDelta(baseSummary, "needs_review", "rejected");
    expect(next.buckets.needs_review).toBe(2);
    expect(next.buckets.rejected).toBe(2);
    expect(next.actionRequired).toBe(4);
  });

  it("unmapped → deferred trims actionRequired and bumps deferred", () => {
    const next = applySummaryDelta(baseSummary, "unmapped", "deferred");
    expect(next.buckets.unmapped).toBe(1);
    expect(next.buckets.deferred).toBe(2);
    expect(next.actionRequired).toBe(4);
  });

  it("clamps at zero rather than going negative when a count is already 0", () => {
    const empty: QueueSummary = {
      actionRequired: 0,
      buckets: { needs_review: 0, unmapped: 0, rejected: 0, deferred: 0 },
      trusted: { auto_linked: 0, confirmed: 0 },
    };
    const next = applySummaryDelta(empty, "needs_review", "confirmed");
    expect(next.buckets.needs_review).toBe(0);
    // Target still increments — 0 + 1 = 1.
    expect(next.trusted.confirmed).toBe(1);
  });
});

describe("optimisticPatchOnMutate", () => {
  it("approving a needs_review row removes it from the Open page and decrements total", () => {
    const qc = new QueryClient();
    const page = pageOf([baseItem, { ...baseItem, matchId: "m-2" }], 2);
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], page);
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    optimisticPatchOnMutate(qc, "m-1", "approve");

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(after?.items).toHaveLength(1);
    expect(after?.items[0].matchId).toBe("m-2");
    expect(after?.total).toBe(1);
    expect(after?.hasMore).toBe(false);

    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary?.buckets.needs_review).toBe(2);
    expect(summary?.trusted.confirmed).toBe(3);
    expect(summary?.actionRequired).toBe(4);
  });

  it("approving an auto_linked row keeps it on the Trusted page but rewrites status", () => {
    const qc = new QueryClient();
    const autoLinked = { ...baseItem, status: "auto_linked" as const };
    const page = pageOf([autoLinked]);
    qc.setQueryData(["matches", "queue", "trusted", "", 1, 50], page);
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    optimisticPatchOnMutate(qc, "m-1", "approve");

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "trusted", "", 1, 50]);
    expect(after?.items).toHaveLength(1);
    expect(after?.items[0].status).toBe("confirmed");
    expect(after?.total).toBe(1);

    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary?.trusted.auto_linked).toBe(3);
    expect(summary?.trusted.confirmed).toBe(3);
  });

  it("rejecting a needs_review row drops it from Open (predicted status falls outside the tab)", () => {
    const qc = new QueryClient();
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], pageOf([baseItem]));
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    optimisticPatchOnMutate(qc, "m-1", "reject");

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(after?.items).toHaveLength(0);
    expect(after?.total).toBe(0);
  });

  it("a row absent from any cached page is a no-op patch but still returns a snapshot", () => {
    const qc = new QueryClient();
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], pageOf([baseItem]));
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    const ctx = optimisticPatchOnMutate(qc, "m-not-in-cache", "approve");

    // Page untouched.
    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(after?.items).toHaveLength(1);
    expect(after?.items[0].status).toBe("needs_review");

    // Summary untouched too — no source/target known.
    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary).toEqual(baseSummary);

    // Snapshot still returned so a later onError rollback is a safe no-op.
    expect(ctx.pageSnapshots).toHaveLength(1);
  });

  it("ignores the summary cache entry when scanning queue pages (different shape, same prefix)", () => {
    const qc = new QueryClient();
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], pageOf([baseItem]));

    // Should not throw / treat the summary as a page.
    expect(() => optimisticPatchOnMutate(qc, "m-1", "approve")).not.toThrow();

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(after?.items).toHaveLength(0);
  });
});

describe("rollbackOptimistic", () => {
  it("restores both page and summary caches to the snapshotted state", () => {
    const qc = new QueryClient();
    const originalPage = pageOf([baseItem, { ...baseItem, matchId: "m-2" }], 2);
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], originalPage);
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    const ctx = optimisticPatchOnMutate(qc, "m-1", "approve");

    // Confirm the patch took effect first.
    const patched = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(patched?.items).toHaveLength(1);

    rollbackOptimistic(qc, ctx);

    const restored = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    expect(restored?.items).toHaveLength(2);
    expect(restored?.items.map((i) => i.matchId)).toEqual(["m-1", "m-2"]);

    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary).toEqual(baseSummary);
  });
});
