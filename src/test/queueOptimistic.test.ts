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
  lastDecisionReason: null,
};

function pageOf(items: ReviewQueueItem[], total = items.length): ReviewQueuePage {
  return { items, total, page: 1, pageSize: 50, hasMore: false };
}

// auto_linked counts toward tabs.open (engine guess still needs human
// ratification). Trusted is human-locked confirmed only. tabs.open = 9
// (needs_review 3 + auto_linked 4 + unmapped 2); tabs.trusted = 2; tabs.archive
// = 2 (rejected 1 + deferred 1).
const baseSummary: QueueSummary = {
  buckets: {
    needs_review: 3,
    auto_linked: 4,
    unmapped: 2,
    confirmed: 2,
    rejected: 1,
    deferred: 1,
  },
  tabs: { open: 9, trusted: 2, archive: 2 },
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

  it("revive → needs_review (restore from rejected/deferred)", () => {
    expect(predictNextStatus("revive")).toBe("needs_review");
  });
});

describe("tabFilterFor", () => {
  it("open aggregates needs_review + auto_linked + unmapped", () => {
    const f = tabFilterFor("open");
    expect(f.has("needs_review")).toBe(true);
    expect(f.has("auto_linked")).toBe(true);
    expect(f.has("unmapped")).toBe(true);
    expect(f.has("confirmed")).toBe(false);
  });

  it("trusted is confirmed only (auto_linked moved to open)", () => {
    const f = tabFilterFor("trusted");
    expect(f.has("confirmed")).toBe(true);
    expect(f.has("auto_linked")).toBe(false);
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
  it("needs_review → confirmed moves a count into the confirmed bucket and trims tabs.open", () => {
    const next = applySummaryDelta(baseSummary, "needs_review", "confirmed");
    expect(next.buckets.needs_review).toBe(2);
    expect(next.buckets.confirmed).toBe(3);
    // tabs.open = needs_review + auto_linked + unmapped → 2 + 4 + 2 = 8
    expect(next.tabs.open).toBe(8);
    expect(next.tabs.trusted).toBe(3);
  });

  it("auto_linked → confirmed trims tabs.open (auto_linked counts toward it)", () => {
    const next = applySummaryDelta(baseSummary, "auto_linked", "confirmed");
    expect(next.buckets.auto_linked).toBe(3);
    expect(next.buckets.confirmed).toBe(3);
    // tabs.open = 3 + 3 + 2 = 8 — auto_linked counts toward action required
    expect(next.tabs.open).toBe(8);
    expect(next.tabs.trusted).toBe(3);
  });

  it("needs_review → rejected moves to archive bucket and trims tabs.open", () => {
    const next = applySummaryDelta(baseSummary, "needs_review", "rejected");
    expect(next.buckets.needs_review).toBe(2);
    expect(next.buckets.rejected).toBe(2);
    expect(next.tabs.open).toBe(8);
    expect(next.tabs.archive).toBe(3);
  });

  it("unmapped → deferred trims tabs.open and bumps deferred", () => {
    const next = applySummaryDelta(baseSummary, "unmapped", "deferred");
    expect(next.buckets.unmapped).toBe(1);
    expect(next.buckets.deferred).toBe(2);
    expect(next.tabs.open).toBe(8);
    expect(next.tabs.archive).toBe(3);
  });

  it("rejected → needs_review (restore) bumps tabs.open", () => {
    const next = applySummaryDelta(baseSummary, "rejected", "needs_review");
    expect(next.buckets.rejected).toBe(0);
    expect(next.buckets.needs_review).toBe(4);
    // 4 + 4 + 2 = 10 — restoring an archived row puts work back on the queue
    expect(next.tabs.open).toBe(10);
    expect(next.tabs.archive).toBe(1);
  });

  it("deferred → needs_review (restore) bumps tabs.open", () => {
    const next = applySummaryDelta(baseSummary, "deferred", "needs_review");
    expect(next.buckets.deferred).toBe(0);
    expect(next.buckets.needs_review).toBe(4);
    expect(next.tabs.open).toBe(10);
    expect(next.tabs.archive).toBe(1);
  });

  it("clamps at zero rather than going negative when a count is already 0", () => {
    const empty: QueueSummary = {
      buckets: {
        needs_review: 0,
        auto_linked: 0,
        unmapped: 0,
        confirmed: 0,
        rejected: 0,
        deferred: 0,
      },
      tabs: { open: 0, trusted: 0, archive: 0 },
    };
    const next = applySummaryDelta(empty, "needs_review", "confirmed");
    expect(next.buckets.needs_review).toBe(0);
    // Target still increments — 0 + 1 = 1.
    expect(next.buckets.confirmed).toBe(1);
    expect(next.tabs.trusted).toBe(1);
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
    expect(summary?.buckets.confirmed).toBe(3);
    expect(summary?.tabs.open).toBe(8);
    expect(summary?.tabs.trusted).toBe(3);
  });

  it("approving an auto_linked row drops it from the Open page (predicted confirmed → trusted)", () => {
    const qc = new QueryClient();
    const autoLinked = { ...baseItem, status: "auto_linked" as const };
    const page = pageOf([autoLinked]);
    // auto_linked now lives on the Open tab, not Trusted.
    qc.setQueryData(["matches", "queue", "open", "", 1, 50], page);
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    optimisticPatchOnMutate(qc, "m-1", "approve");

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "open", "", 1, 50]);
    // Confirmed isn't in the Open filter, so the row drops out instantly.
    expect(after?.items).toHaveLength(0);
    expect(after?.total).toBe(0);

    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary?.buckets.auto_linked).toBe(3);
    expect(summary?.buckets.confirmed).toBe(3);
    expect(summary?.tabs.open).toBe(8);
    expect(summary?.tabs.trusted).toBe(3);
  });

  it("reviving a rejected row drops it from the Archive page (predicted needs_review → open)", () => {
    const qc = new QueryClient();
    const rejected = { ...baseItem, status: "rejected" as const };
    const page = pageOf([rejected]);
    qc.setQueryData(["matches", "queue", "archive", "", 1, 50], page);
    qc.setQueryData(["matches", "queue", "summary"], baseSummary);

    optimisticPatchOnMutate(qc, "m-1", "revive");

    const after = qc.getQueryData<ReviewQueuePage>(["matches", "queue", "archive", "", 1, 50]);
    expect(after?.items).toHaveLength(0);

    const summary = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);
    expect(summary?.buckets.rejected).toBe(0);
    expect(summary?.buckets.needs_review).toBe(4);
    // Restoring a row puts it back on the action-required pile.
    expect(summary?.tabs.open).toBe(10);
    expect(summary?.tabs.archive).toBe(1);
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
