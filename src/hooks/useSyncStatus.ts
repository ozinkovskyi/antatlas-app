import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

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

// In mock mode the onboarding step-3 progress bar fills via two snapshots:
// the first poll returns an active 50%-progress org job, the next returns a
// completed one. The OnboardingPage's auto-redirect-on-done fires ~1.5s after
// that flip. Total perceived time ≈ refetchInterval (3s) + redirect (1.5s).
let mockSyncStartedAt: number | null = null;
function buildMockSyncJobs(): SyncJob[] {
  if (mockSyncStartedAt == null) mockSyncStartedAt = Date.now();
  const elapsedMs = Date.now() - mockSyncStartedAt;
  const startedAt = new Date(mockSyncStartedAt).toISOString();
  if (elapsedMs < 2500) {
    return [
      {
        id: "sync-mock-001",
        scope: "org",
        repoId: null,
        status: "active",
        progress: 50,
        error: null,
        startedAt,
        completedAt: null,
      },
    ];
  }
  return [
    {
      id: "sync-mock-001",
      scope: "org",
      repoId: null,
      status: "done",
      progress: 100,
      error: null,
      startedAt,
      completedAt: new Date().toISOString(),
    },
  ];
}

export function useSyncStatus() {
  const api = useApi();

  const query = useQuery({
    queryKey: ["sync-status", isMock()],
    queryFn: () => {
      if (isMock()) return buildMockSyncJobs();
      return api.get<{ jobs: SyncJob[] }>("/api/v1/github/sync-status").then((r) => r.jobs);
    },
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
