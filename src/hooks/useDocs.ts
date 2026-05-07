import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

export interface DocService {
  serviceNodeId: string;
  name: string;
  repoId: string | null;
  hasDoc: boolean;
  docStatus: "created" | "generating" | "failed" | "skipped" | null;
  confluencePageId: string | null;
  generatedAt: string | null;
}

export interface DocCoverage {
  services: DocService[];
  summary: {
    total: number;
    documented: number;
    missing: number;
    coveragePercent: number;
  };
}

export interface DocGeneration {
  id: string;
  orgId: string;
  serviceNodeId: string | null;
  repoId: string | null;
  confluencePageId: string | null;
  spaceId: string | null;
  title: string;
  status: "pending" | "generating" | "created" | "failed" | "skipped";
  progress: number;
  error: string | null;
  generatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConfluenceSpace {
  id: string;
  confluenceSpaceId: string;
  key: string;
  name: string;
  type: string;
}

export function useDocCoverage() {
  const api = useApi();
  return useQuery({
    queryKey: ["docs", "coverage"],
    queryFn: () => api.get<DocCoverage>("/api/v1/docs/coverage"),
  });
}

export function useDocGenerations(options?: { refetchInterval?: number | false }) {
  const api = useApi();
  return useQuery({
    queryKey: ["docs", "generations", isMock()],
    queryFn: () => {
      if (isMock()) return [] as DocGeneration[];
      return api.get<{ generations: DocGeneration[] }>("/api/v1/docs/generations").then((r) => r.generations);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useConfluenceSpaces() {
  const api = useApi();
  return useQuery({
    queryKey: ["confluence", "spaces", isMock()],
    queryFn: () => {
      if (isMock()) {
        return [
          { id: "space-mock-001", confluenceSpaceId: "PLAT", key: "PLAT", name: "Platform Runbooks", type: "global" },
          { id: "space-mock-002", confluenceSpaceId: "DATA", key: "DATA", name: "Data Pipeline Wiki", type: "global" },
          { id: "space-mock-003", confluenceSpaceId: "MOBILE", key: "MOBILE", name: "Mobile Engineering", type: "global" },
          { id: "space-mock-004", confluenceSpaceId: "ENGDOC", key: "ENGDOC", name: "Engineering Docs", type: "global" },
        ] as ConfluenceSpace[];
      }
      return api.get<{ spaces: ConfluenceSpace[] }>("/api/v1/confluence/spaces").then((r) => r.spaces);
    },
  });
}

export function useGenerateDocs() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      spaceId: string;
      parentPageId?: string;
      serviceNodeIds?: string[];
      dryRun?: boolean;
    }) => api.post<{ status: string }>("/api/v1/docs/generate", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["docs"] });
    },
  });
}
