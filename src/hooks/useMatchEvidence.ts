import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { MatchEvidence, MatchStatus, MatchTarget, SignalType } from "@/data/types";
import evidenceFixtures from "@/data/matchEvidenceFixtures.json";
import reviewQueueFixtures from "@/data/reviewQueueFixtures.json";
import {
  optimisticPatchOnMutate,
  rollbackOptimistic,
  type OptimisticContext,
} from "./queueOptimistic";

import { isMock } from "@/lib/demoMode";
const evidenceById = evidenceFixtures as Record<string, MatchEvidence>;

export function useMatchEvidence(matchId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ["match", "evidence", matchId, isMock()],
    queryFn: async () => {
      if (isMock()) {
        const fixture = matchId ? evidenceById[matchId] : undefined;
        if (!fixture) throw new Error(`No mock evidence for matchId=${matchId}`);
        return fixture;
      }
      return api.get<MatchEvidence>(`/api/v1/matches/${matchId}/evidence`);
    },
    enabled: matchId != null,
  });
}

// N5: Review queue listing — backed by GET /api/v1/matches.
// Default status is "needs_review" so the page can be opened with no params.
export interface ReviewQueueItem {
  matchId: string;
  status: MatchStatus;
  score: number | null;
  decidedAt: string;
  updatedAt: string;
  docSource: {
    id: string;
    title: string;
    url: string | null;
    provider: string;
  };
  target: MatchTarget | null;
  signalCount: number;
  topSignalType: SignalType | null;
  // Most recent MatchDecisionLog.reason for this match, or null when there is
  // no log yet. Surfaced inline on Archive rows so reviewers can scan why a
  // match was rejected/deferred without opening the drawer (P3).
  lastDecisionReason: string | null;
}

export interface ReviewQueuePage {
  items: ReviewQueueItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

// Canonical queue counts — single source of truth for the Freshness "Needs review"
// badge and the Review Queue tab counts. Backend pre-aggregates per-tab totals;
// the UI never re-derives them. See packages/api/src/routes/matches.ts and
// packages/shared/.../queueBuckets.ts.
//
// `buckets` carries raw per-status counts (used by sub-chips and queueOptimistic
// when predicting a row transition). `tabs` carries the three pre-aggregated
// virtual-tab totals reviewers see in the header — one shape per tab so
// STATUS_TABS reads them uniformly (no FE math, no per-tab indirection).
export interface QueueSummary {
  buckets: {
    needs_review: number;
    auto_linked: number;
    unmapped: number;
    confirmed: number;
    rejected: number;
    deferred: number;
  };
  tabs: {
    open: number;     // needs_review + auto_linked + unmapped
    trusted: number;  // confirmed
    archive: number;  // rejected + deferred
  };
}

// Mock-mode helper. Derives both per-status buckets and the three pre-aggregated
// virtual-tab totals from the same fixture array used by useReviewQueue, so the
// header chip counts stay in sync with what the user actually sees in each tab.
function deriveMockQueueSummary(): QueueSummary {
  const items = reviewQueueFixtures as ReviewQueueItem[];
  const buckets = {
    needs_review: 0,
    auto_linked: 0,
    unmapped: 0,
    confirmed: 0,
    rejected: 0,
    deferred: 0,
  };
  for (const item of items) {
    if (item.status in buckets) buckets[item.status as keyof typeof buckets] += 1;
  }
  return {
    buckets,
    tabs: {
      open: buckets.needs_review + buckets.auto_linked + buckets.unmapped,
      trusted: buckets.confirmed,
      archive: buckets.rejected + buckets.deferred,
    },
  };
}

export function useQueueSummary() {
  const api = useApi();
  return useQuery({
    queryKey: ["matches", "queue", "summary", isMock()],
    queryFn: () => {
      if (isMock()) return deriveMockQueueSummary();
      return api.get<QueueSummary>("/api/v1/matches/queue/summary");
    },
  });
}

// Three virtual queue tabs the API resolves into MatchStatus filters.
// "open" aggregates needs_review + auto_linked + unmapped (action-required —
// auto_linked is the engine's guess and still needs human ratification);
// "trusted" is human-locked confirmed only (read-only audit); "archive"
// aggregates rejected + deferred (recoverable history — both can be Restored
// back to needs_review).
export type QueueTab = MatchStatus | "open" | "trusted" | "archive";

// Mock-mode helper. Resolves a virtual-tab into the same per-status filter the
// backend applies (queueBuckets.ts), so the mock and live paths show the same
// row sets when toggled. spaceId is ignored in mock mode — the fixtures don't
// carry space membership; revisit if a Coverage-gaps deeplink screenshot is needed.
function filterMockReviewQueue(
  status: QueueTab,
  q: string,
  page: number,
  pageSize: number,
): ReviewQueuePage {
  const all = reviewQueueFixtures as ReviewQueueItem[];
  const tabFilter = (item: ReviewQueueItem): boolean => {
    if (status === "open") {
      return item.status === "needs_review" || item.status === "auto_linked" || item.status === "unmapped";
    }
    if (status === "trusted") return item.status === "confirmed";
    if (status === "archive") return item.status === "rejected" || item.status === "deferred";
    return item.status === status;
  };
  const qLower = q.toLowerCase();
  const filtered = all.filter((item) => {
    if (!tabFilter(item)) return false;
    if (!qLower) return true;
    return (
      item.docSource.title.toLowerCase().includes(qLower) ||
      (item.target?.name.toLowerCase().includes(qLower) ?? false)
    );
  });
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);
  return { items, total: filtered.length, page, pageSize, hasMore: start + pageSize < filtered.length };
}

export function useReviewQueue(opts: { status?: QueueTab; q?: string; spaceId?: string; repoId?: string; page?: number; pageSize?: number } = {}) {
  const api = useApi();
  const status = opts.status ?? "open";
  const q = opts.q?.trim() ?? "";
  const spaceId = opts.spaceId ?? "";
  const repoId = opts.repoId ?? "";
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? 50;
  return useQuery({
    queryKey: ["matches", "queue", status, q, spaceId, repoId, page, pageSize, isMock()],
    queryFn: () => {
      if (isMock()) return filterMockReviewQueue(status, q, page, pageSize);
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (q) params.set("q", q);
      // P3 — Coverage gaps deeplink. When set, filters the queue to
      // matches whose ConfluencePage lives in this space.
      if (spaceId) params.set("spaceId", spaceId);
      // Repo diagnostics deeplink. Filters the queue to matches whose
      // target repository is this one.
      if (repoId) params.set("repoId", repoId);
      return api.get<ReviewQueuePage>(`/api/v1/matches?${params}`);
    },
  });
}

interface ApproveInput {
  matchId: string;
  reason?: string;
}

interface RejectInput {
  matchId: string;
  reason?: string;
}

interface DeferInput {
  matchId: string;
  reason?: string;
}

interface ReviveInput {
  matchId: string;
  reason?: string;
}

interface EditInput {
  matchId: string;
  target: Pick<MatchTarget, "kind" | "id">;
  reason?: string;
}

// RA-4: optimistic queue updates. onMutate snapshots the current cache and
// rewrites it as if the server had already accepted the action — the row
// drops out of (or stays in) the visible page instantly. onError rolls back
// from the snapshot. onSettled keeps the existing invalidate so the server
// reconciles whatever the optimistic prediction got wrong.
export function useApproveMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<MatchEvidence, unknown, ApproveInput, OptimisticContext>({
    mutationFn: ({ matchId, reason }) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/approve`, { reason }),
    onMutate: ({ matchId }) => optimisticPatchOnMutate(qc, matchId, "approve"),
    onError: (_err, _vars, ctx) => {
      if (ctx) rollbackOptimistic(qc, ctx);
    },
    onSettled: (_data, _err, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}

export function useRejectMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<MatchEvidence, unknown, RejectInput, OptimisticContext>({
    mutationFn: ({ matchId, reason }) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/reject`, { reason }),
    onMutate: ({ matchId }) => optimisticPatchOnMutate(qc, matchId, "reject"),
    onError: (_err, _vars, ctx) => {
      if (ctx) rollbackOptimistic(qc, ctx);
    },
    onSettled: (_data, _err, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}

export function useDeferMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<MatchEvidence, unknown, DeferInput, OptimisticContext>({
    mutationFn: ({ matchId, reason }) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/defer`, { reason }),
    onMutate: ({ matchId }) => optimisticPatchOnMutate(qc, matchId, "defer"),
    onError: (_err, _vars, ctx) => {
      if (ctx) rollbackOptimistic(qc, ctx);
    },
    onSettled: (_data, _err, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
    },
  });
}

// RA-2: revives a deferred match back into needs_review. Powers the Defer
// toast Undo. Optimistic patch removes the row from any cached archive page
// and updates the summary; onSettled invalidate refetches Open so the row
// reappears in the action-required tab.
export function useReviveMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<MatchEvidence, unknown, ReviveInput, OptimisticContext>({
    mutationFn: ({ matchId, reason }) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/revive`, { reason }),
    onMutate: ({ matchId }) => optimisticPatchOnMutate(qc, matchId, "revive"),
    onError: (_err, _vars, ctx) => {
      if (ctx) rollbackOptimistic(qc, ctx);
    },
    onSettled: (_data, _err, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
    },
  });
}

export function useEditMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, target, reason }: EditInput) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/edit`, { target, reason }),
    onSuccess: (_, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}

interface UnconfirmInput {
  matchId: string;
  reason?: string;
}

// P2.2 — drawer-only "Re-open for review" affordance. confirmed is otherwise
// HUMAN_LOCKED, so this is the single deliberate path back to needs_review and
// it's intentionally not exposed as a row button. No optimistic patch — it's
// rare enough that an honest spinner reads better than the optimistic-then-
// reconcile flicker; the drawer closes on success and the queue refetches.
// Invalidate freshness because confirmed → needs_review drops the match out of
// the trusted set that drives freshness rows.
export function useUnconfirmMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, reason }: UnconfirmInput) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/unconfirm`, { reason }),
    onSuccess: (_, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}
