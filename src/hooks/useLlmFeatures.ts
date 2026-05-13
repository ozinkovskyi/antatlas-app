import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

// D1 — typed access to the LLM-features consent endpoint. Surfaced on the
// Confluence connection card because that's the data class being gated.
//
// Trust note: docBodyToLLM is a SEPARATE consent from noLLMMode (which
// governs metadata-only LLM calls). The UI must say "doc body" explicitly
// so users don't conflate the two — see system design memo §2.

export interface LlmFeaturesShape {
  docBodyToLLM: boolean;
  drafterTokenBudgetPerHour: number;
  // K3 — per-org override for the drafter's max-body-bytes cap. Default
  // 100K; bounded 10K–500K at the API. Defaults to the global constant
  // when no row exists.
  drafterMaxBodyBytes: number;
  // F2 — server-wide env flag (read-only). The Approve button gates on
  // this; the API route is still authoritative if the flag flips between
  // page-load and click (returns 503 in that case).
  confluenceWritebackEnabled: boolean;
}

export interface LlmFeaturesUpdate {
  docBodyToLLM?: boolean;
  drafterTokenBudgetPerHour?: number;
  drafterMaxBodyBytes?: number;
}

const DEFAULT_LLM_FEATURES: LlmFeaturesShape = {
  docBodyToLLM: false,
  drafterTokenBudgetPerHour: 10000,
  drafterMaxBodyBytes: 100000,
  confluenceWritebackEnabled: false,
};

export function useLlmFeatures() {
  const api = useApi();
  return useQuery({
    queryKey: ["llm-features", isMock()],
    queryFn: () => {
      if (isMock()) return DEFAULT_LLM_FEATURES;
      return api.get<LlmFeaturesShape>("/api/v1/settings/llm-features");
    },
  });
}

export function useUpdateLlmFeatures() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: LlmFeaturesUpdate) => {
      if (isMock()) return DEFAULT_LLM_FEATURES;
      return api.put<LlmFeaturesShape>("/api/v1/settings/llm-features", body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["llm-features"] });
    },
  });
}
