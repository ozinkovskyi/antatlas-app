import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";
import freshnessConfigFixtures from "@/data/freshnessConfigFixtures.json";
import retentionLastRunFixtures from "@/data/retentionLastRunFixtures.json";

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
  // P2.7 — retention TTLs in days. matchDecisionLog default is null
  // (= keep indefinitely); only positive integers override.
  retainRepoChangeEventDays: number;
  retainTrailEventDays: number;
  retainSourceFetchAuditDays: number;
  retainMatchDecisionLogDays: number | null;
}

export interface FreshnessConfigResponse {
  defaults: FreshnessConfigShape;
  overrides: {
    categoryWeights: Record<string, number> | null;
    relevanceThreshold: number | null;
    driftingMaxDays: number | null;
    noLLMMode: boolean;
    retainRepoChangeEventDays: number | null;
    retainTrailEventDays: number | null;
    retainSourceFetchAuditDays: number | null;
    retainMatchDecisionLogDays: number | null;
  };
  resolved: FreshnessConfigShape;
}

export interface FreshnessConfigUpdate {
  categoryWeights?: Partial<Record<FileCategory, number>> | null;
  relevanceThreshold?: number | null;
  driftingMaxDays?: number | null;
  noLLMMode?: boolean | null;
  retainRepoChangeEventDays?: number | null;
  retainTrailEventDays?: number | null;
  retainSourceFetchAuditDays?: number | null;
  retainMatchDecisionLogDays?: number | null;
}

export function useFreshnessConfig() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness-config", isMock()],
    queryFn: () => {
      if (isMock()) return freshnessConfigFixtures as FreshnessConfigResponse;
      return api.get<FreshnessConfigResponse>("/api/v1/settings/freshness-config");
    },
  });
}

export function useUpdateFreshnessConfig() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: FreshnessConfigUpdate) => {
      if (isMock()) {
        // Echo back the resolved shape from the fixture — the panel's optimistic
        // UI doesn't actually persist anywhere in mock mode.
        return { resolved: (freshnessConfigFixtures as FreshnessConfigResponse).resolved };
      }
      return api.put<{ resolved: FreshnessConfigShape }>("/api/v1/settings/freshness-config", body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["freshness-config"] });
    },
  });
}

// P3.B.7 — most recent retention sweep for the caller's org. Null when
// no sweep has happened yet (e.g. brand-new org). The Settings →
// Data retention panel renders all four states (loading, never, success,
// error). Polled every 60s so the panel updates without a manual reload
// after the next 03:00 UTC sweep.
export interface RetentionLastRun {
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  repoChangeEventDeleted: number;
  trailEventDeleted: number;
  sourceFetchAuditDeleted: number;
  matchDecisionLogDeleted: number;
  errorMessage: string | null;
}

export function useLastRetentionSweep() {
  const api = useApi();
  return useQuery<RetentionLastRun | null>({
    queryKey: ["retention-last-run", isMock()],
    queryFn: () => {
      if (isMock()) return retentionLastRunFixtures as RetentionLastRun;
      return api.get<RetentionLastRun | null>("/api/v1/settings/retention/last-run");
    },
    staleTime: 60_000,
  });
}
