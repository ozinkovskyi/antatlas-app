// RA-4: optimistic cache patches for the Review Queue mutation hooks.
// Approve/Reject/Defer normally wait for the server → invalidate → refetch
// before the row drops out of the table — 600–1200ms of perceived lag on a
// queue meant for fast triage. This module rewrites the cached page (and the
// queue summary) in `onMutate`, snapshots the pre-mutate state in context, and
// rolls back from snapshot on `onError`. `onSettled` still runs the existing
// invalidate so the server has the final say.

import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { MatchStatus } from "@/data/types";
import type { ReviewQueuePage, QueueSummary, QueueTab } from "./useMatchEvidence";

export type ReviewAction = "approve" | "reject" | "defer" | "revive";

// Mutation → terminal status the row will land on if the server accepts.
// Anchored to matchReview.ts: approveMatch → "confirmed", rejectMatch →
// "rejected", deferMatch → "deferred", reviveMatch → "needs_review". editMatch
// is intentionally excluded — retargeting changes more than just status (target
// ids), so optimistic rewrite is unsafe there.
export function predictNextStatus(action: ReviewAction): MatchStatus {
  if (action === "approve") return "confirmed";
  if (action === "reject") return "rejected";
  if (action === "revive") return "needs_review";
  return "deferred";
}

// Maps a queue tab key (the value in queryKey[2]) to the set of MatchStatus
// values the server returns for that tab. Mirrors the listQuerySchema mapping
// in packages/api/src/routes/matches.ts. Used to decide whether a row whose
// status just changed still belongs in the cached page or should be removed.
// auto_linked moved into "open" because it still requires human ratification;
// "trusted" is human-locked confirmed only.
export function tabFilterFor(tab: QueueTab): Set<MatchStatus> {
  if (tab === "open") return new Set<MatchStatus>(["needs_review", "auto_linked", "unmapped"]);
  if (tab === "trusted") return new Set<MatchStatus>(["confirmed"]);
  if (tab === "archive") return new Set<MatchStatus>(["rejected", "deferred"]);
  return new Set<MatchStatus>([tab as MatchStatus]);
}

// Applies a single-row status transition to the summary numbers. Decrements
// the source bucket, increments the target, then recomputes the three tab
// totals so the Open / Trusted / Archive badges and the Freshness "needs
// review" chip stay honest while the real request is on the wire.
export function applySummaryDelta(
  summary: QueueSummary,
  from: MatchStatus,
  to: MatchStatus,
): QueueSummary {
  // Defensive: if the running backend hasn't been restarted yet and serves the
  // legacy summary shape (no `buckets` field), start from zeros instead of
  // crashing. The next refetch will overwrite this with real data.
  const buckets = { ...(summary.buckets ?? {
    needs_review: 0,
    auto_linked: 0,
    unmapped: 0,
    confirmed: 0,
    rejected: 0,
    deferred: 0,
  }) };

  const dec = (s: MatchStatus, n: number): void => {
    buckets[s] = Math.max(0, buckets[s] + n);
  };

  dec(from, -1);
  dec(to, 1);

  return {
    buckets,
    tabs: {
      open: buckets.needs_review + buckets.auto_linked + buckets.unmapped,
      trusted: buckets.confirmed,
      archive: buckets.rejected + buckets.deferred,
    },
  };
}

export interface OptimisticContext {
  // Snapshots of every page cache entry we touched. Rollback restores them
  // verbatim so a mid-flight error doesn't leave the UI showing fake state.
  pageSnapshots: Array<[QueryKey, ReviewQueuePage]>;
  summarySnapshot: QueueSummary | undefined;
}

// Returns true when `data` looks like a ReviewQueuePage (has an `items` array).
// `getQueriesData({ queryKey: ["matches", "queue"] })` matches the summary
// cache too — it shares the same prefix — so we filter by shape.
function isReviewQueuePage(data: unknown): data is ReviewQueuePage {
  return typeof data === "object" && data !== null && Array.isArray((data as ReviewQueuePage).items);
}

// onMutate handler: snapshot, then patch every cached queue page + the
// summary. Returns the snapshot in `context` so onError can roll back.
export function optimisticPatchOnMutate(
  qc: QueryClient,
  matchId: string,
  action: ReviewAction,
): OptimisticContext {
  const pageEntries = qc.getQueriesData<ReviewQueuePage>({ queryKey: ["matches", "queue"] });
  const summarySnapshot = qc.getQueryData<QueueSummary>(["matches", "queue", "summary"]);

  // Snapshot first so rollback is exact, then mutate in place.
  const pageSnapshots: Array<[QueryKey, ReviewQueuePage]> = [];
  for (const [key, data] of pageEntries) {
    if (!isReviewQueuePage(data)) continue;
    pageSnapshots.push([key, data]);
  }

  // The matchId belongs to a row the user just clicked, so it must live in at
  // least one cached page. Find its current status from the first page that
  // contains it — drives the summary delta.
  let currentStatus: MatchStatus | null = null;
  for (const [, data] of pageSnapshots) {
    const row = data.items.find((it) => it.matchId === matchId);
    if (row) {
      currentStatus = row.status;
      break;
    }
  }

  if (!currentStatus) {
    // Nothing to patch — the row isn't in any cached page (e.g., the queue was
    // never visited this session). Server reconciliation on settle will fill
    // in the truth. Snapshot is still returned so onError is a safe no-op.
    return { pageSnapshots, summarySnapshot };
  }

  const nextStatus = predictNextStatus(action);

  for (const [key, data] of pageSnapshots) {
    const tab = key[2] as QueueTab | undefined;
    if (tab === undefined || tab === ("summary" as unknown)) continue;
    const filter = tabFilterFor(tab);
    const idx = data.items.findIndex((it) => it.matchId === matchId);
    if (idx === -1) continue;

    if (filter.has(nextStatus)) {
      // Row stays in this tab — rewrite its status field so STATUS_BADGE
      // re-renders to the new label without a network round-trip.
      const newItems = data.items.slice();
      newItems[idx] = { ...newItems[idx], status: nextStatus };
      qc.setQueryData<ReviewQueuePage>(key, { ...data, items: newItems });
    } else {
      // Row leaves this tab — drop it and decrement total. hasMore depends on
      // skip + items.length < total, so recompute against the new totals.
      const newItems = data.items.filter((_, i) => i !== idx);
      const newTotal = Math.max(0, data.total - 1);
      const skip = (data.page - 1) * data.pageSize;
      qc.setQueryData<ReviewQueuePage>(key, {
        ...data,
        items: newItems,
        total: newTotal,
        hasMore: skip + newItems.length < newTotal,
      });
    }
  }

  if (summarySnapshot) {
    qc.setQueryData<QueueSummary>(
      ["matches", "queue", "summary"],
      applySummaryDelta(summarySnapshot, currentStatus, nextStatus),
    );
  }

  return { pageSnapshots, summarySnapshot };
}

// onError handler: restore every snapshot. Rolls back both the per-page
// caches and the summary to their pre-mutate state.
export function rollbackOptimistic(qc: QueryClient, ctx: OptimisticContext): void {
  for (const [key, data] of ctx.pageSnapshots) {
    qc.setQueryData(key, data);
  }
  if (ctx.summarySnapshot) {
    qc.setQueryData(["matches", "queue", "summary"], ctx.summarySnapshot);
  }
}
