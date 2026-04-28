import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { MatchEvidence, MatchStatus, MatchTarget, SignalType } from "@/data/types";

export function useMatchEvidence(matchId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ["match", "evidence", matchId],
    queryFn: () => api.get<MatchEvidence>(`/api/v1/matches/${matchId}/evidence`),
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

export function useReviewQueue(opts: { status?: MatchStatus; page?: number; pageSize?: number } = {}) {
  const api = useApi();
  const status = opts.status ?? "needs_review";
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? 50;
  return useQuery({
    queryKey: ["matches", "queue", status, page, pageSize],
    queryFn: () => {
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(pageSize),
      });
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

interface EditInput {
  matchId: string;
  target: Pick<MatchTarget, "kind" | "id">;
  reason?: string;
}

export function useApproveMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, reason }: ApproveInput) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/approve`, { reason }),
    onSuccess: (_, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}

export function useRejectMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, reason }: RejectInput) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/reject`, { reason }),
    onSuccess: (_, { matchId }) => {
      qc.invalidateQueries({ queryKey: ["match", "evidence", matchId] });
      qc.invalidateQueries({ queryKey: ["matches", "queue"] });
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}

export function useDeferMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ matchId, reason }: DeferInput) =>
      api.post<MatchEvidence>(`/api/v1/matches/${matchId}/defer`, { reason }),
    onSuccess: (_, { matchId }) => {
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
