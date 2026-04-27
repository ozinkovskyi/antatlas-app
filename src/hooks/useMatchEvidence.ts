import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { MatchEvidence, MatchTarget } from "@/data/types";

export function useMatchEvidence(matchId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ["match", "evidence", matchId],
    queryFn: () => api.get<MatchEvidence>(`/api/v1/matches/${matchId}/evidence`),
    enabled: matchId != null,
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
      qc.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}
