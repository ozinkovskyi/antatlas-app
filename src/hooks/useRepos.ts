import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import reposFixtures from "@/data/reposFixtures.json";
import { isMock } from "@/lib/demoMode";

export interface Repo {
  id: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  language: string | null;
  fileCount: number;
  lastSyncedAt: string | null;
  updatedAt: string;
}

export function useRepos(options?: { refetchInterval?: number | false }) {
  const api = useApi();
  return useQuery({
    queryKey: ["repos", isMock()],
    queryFn: () => {
      if (isMock()) return reposFixtures as Repo[];
      return api.get<{ repos: Repo[] }>("/api/v1/repos").then((r) => r.repos);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useDeleteRepo() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.del(`/api/v1/repos/${repoId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["repos"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
}

export function useSyncRepo() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.post(`/api/v1/repos/${repoId}/sync`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repos"] }),
  });
}

export type MatchStatus =
  | "auto_linked"
  | "confirmed"
  | "needs_review"
  | "rejected"
  | "deferred"
  | "unmapped";

export type FreshnessSkipReason =
  | "NO_DOC_SOURCE"
  | "NO_TRUSTED_MATCH"
  | "MATCH_UNTRUSTED_MID_COMPUTE"
  | "NO_RELEVANT_EVENTS"
  | "NO_TRANSITION"
  | "DEDUP_OPEN_PROPOSAL";

export interface RepoDiagnostics {
  repo: { id: string; name: string; fullName: string; lastSyncedAt: string | null };
  matches: Record<MatchStatus, number>;
  pagesLinked: number;
  pagesWithoutDocSource: number;
  lastSyncSkipReasons: Record<FreshnessSkipReason, number>;
  lastSync: {
    id: string;
    startedAt: string;
    completedAt: string | null;
    status: string;
  } | null;
}

export function useRepoDiagnostics(repoId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: ["repos", repoId, "diagnostics"],
    queryFn: () => api.get<RepoDiagnostics>(`/api/v1/repos/${repoId}/diagnostics`),
    enabled: !!repoId,
  });
}

export interface RepoSyncRun {
  id: string;
  scope: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  skipReasons: Partial<Record<FreshnessSkipReason, number>>;
}

export function useRepoSyncRuns(repoId: string | undefined, limit = 20) {
  const api = useApi();
  return useQuery({
    queryKey: ["repos", repoId, "sync-runs", limit],
    queryFn: () =>
      api.get<{ runs: RepoSyncRun[] }>(`/api/v1/repos/${repoId}/sync-runs?limit=${limit}`),
    enabled: !!repoId,
  });
}
