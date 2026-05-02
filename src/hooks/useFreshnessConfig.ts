import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";

// P3.A.1 — typed access to the per-org freshness config endpoint.
//
// Backend exposes /api/v1/settings/freshness-config which returns three
// shapes side-by-side so the UI can render "default = 0.4" alongside an
// override slider without re-fetching: {defaults, overrides, resolved}.
// PUT accepts a partial body — only fields present are written; passing
// `null` for a field reverts that field to the shared default.

export type FileCategory = "api" | "schema" | "doc" | "other" | "config" | "infra" | "test";

export interface FreshnessConfigShape {
  categoryWeights: Record<FileCategory, number>;
  relevanceThreshold: number;
  driftingMaxDays: number;
  noLLMMode: boolean;
}

export interface FreshnessConfigResponse {
  defaults: FreshnessConfigShape;
  overrides: {
    categoryWeights: Record<string, number> | null;
    relevanceThreshold: number | null;
    driftingMaxDays: number | null;
    noLLMMode: boolean;
  };
  resolved: FreshnessConfigShape;
}

export interface FreshnessConfigUpdate {
  categoryWeights?: Partial<Record<FileCategory, number>> | null;
  relevanceThreshold?: number | null;
  driftingMaxDays?: number | null;
  noLLMMode?: boolean | null;
}

export function useFreshnessConfig() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness-config"],
    queryFn: () => api.get<FreshnessConfigResponse>("/api/v1/settings/freshness-config"),
  });
}

export function useUpdateFreshnessConfig() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: FreshnessConfigUpdate) =>
      api.put<{ resolved: FreshnessConfigShape }>("/api/v1/settings/freshness-config", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["freshness-config"] });
    },
  });
}
