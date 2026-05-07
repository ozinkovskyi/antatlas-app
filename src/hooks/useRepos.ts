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
