import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { MatchEvidence, MatchStatus, MatchTarget, SignalType } from "@/data/types";
import evidenceFixtures from "@/data/matchEvidenceFixtures.json";
import {
  optimisticPatchOnMutate,
  rollbackOptimistic,
  type OptimisticContext,
} from "./queueOptimistic";

const USE_MOCK = import.meta.env.VITE_USE_MOCK_FRESHNESS === "true";
const evidenceById = evidenceFixtures as Record<string, MatchEvidence>;

export function useMatchEvidence(matchId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ["match", "evidence", matchId, USE_MOCK],
    queryFn: async () => {
      if (USE_MOCK) {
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
}

export interface ReviewQueuePage {
  items: ReviewQueueItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

// Canonical bucket totals — single source of truth for the Freshness "Needs review"
// badge and the Review Queue tab counts. Backend route is the only place that
// decides what "action required" means; the UI never re-derives this number.
// See packages/api/src/routes/matches.ts and packages/shared/.../queueBuckets.ts.
export interface QueueSummary {
  actionRequired: number;
  buckets: {
    needs_review: number;
    unmapped: number;
    rejected: number;
    deferred: number;
  };
  // Trusted statuses are read-only tabs in the queue UI — kept separate so
  // they never leak into the action-required total.
  trusted: {
    auto_linked: number;
    confirmed: number;
  };
}

export function useQueueSummary() {
  const api = useApi();
  return useQuery({
    queryKey: ["matches", "queue", "summary"],
    queryFn: () => api.get<QueueSummary>("/api/v1/matches/queue/summary"),
  });
}

// "open" is a virtual queue tab that the API resolves to needs_review + unmapped.
// "open" aggregates needs_review + unmapped (action-required); "trusted"
// aggregates auto_linked + confirmed (read-only audit); "archive" aggregates
// rejected + deferred (terminal audit history). All three were separate tabs
// historically; reviewers treat each pair as a single list.
export type QueueTab = MatchStatus | "open" | "trusted" | "archive";

export function useReviewQueue(opts: { status?: QueueTab; q?: string; page?: number; pageSize?: number } = {}) {
  const api = useApi();
  const status = opts.status ?? "open";
  const q = opts.q?.trim() ?? "";
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? 50;
  return useQuery({
    queryKey: ["matches", "queue", status, q, page, pageSize],
    queryFn: () => {
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (q) params.set("q", q);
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
