import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";

export interface SyncJob {
  id: string;
  scope: "org" | "repo";
  repoId: string | null;
  status: "active" | "done" | "failed";
  progress: number;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export function useSyncStatus() {
  const api = useApi();

  const query = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => api.get<{ jobs: SyncJob[] }>("/api/v1/github/sync-status").then((r) => r.jobs),
    refetchInterval: (query) => {
      const jobs = query.state.data;
      const hasActive = jobs?.some((j) => j.status === "active");
      return hasActive ? 3000 : false;
    },
  });

  const hasActiveOrgSync = query.data?.some((j) => j.scope === "org" && j.status === "active") ?? false;

  const getRepoSync = (repoId: string) =>
    query.data?.find((j) => j.repoId === repoId && j.status === "active") ?? null;

  const getLatestCompleted = () =>
    query.data?.find((j) => j.status === "done" || j.status === "failed") ?? null;

  return { ...query, hasActiveOrgSync, getRepoSync, getLatestCompleted };
}
