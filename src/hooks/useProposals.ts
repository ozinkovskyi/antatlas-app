import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { DocProposalStatus, DocUpdateProposal } from "@/data/types";

interface ListResponse {
  proposals: DocUpdateProposal[];
}

export function useProposals(params: { matchId?: string | null; status?: DocProposalStatus } = {}) {
  const api = useApi();
  const { matchId, status = "open" } = params;
  return useQuery({
    queryKey: ["proposals", { matchId: matchId ?? null, status }],
    queryFn: async () => {
      const qs = new URLSearchParams({ status });
      if (matchId) qs.set("matchId", matchId);
      const res = await api.get<ListResponse>(`/api/v1/proposals?${qs.toString()}`);
      return res.proposals;
    },
    enabled: matchId !== null,
  });
}

interface DismissInput {
  id: string;
  reason: string;
}

export function useDismissProposal() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: DismissInput) =>
      api.post<DocUpdateProposal>(`/api/v1/proposals/${id}/dismiss`, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
    },
  });
}
