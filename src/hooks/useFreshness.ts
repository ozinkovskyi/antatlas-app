import { useQuery, useMutation } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { FreshnessItem, MatchStatus } from "@/data/types";
import fixtures from "@/data/freshnessFixtures.json";

const USE_MOCK = import.meta.env.VITE_USE_MOCK_FRESHNESS === "true";

export interface ApiFreshnessItem {
  id: string;
  pageId: string;
  pageTitle: string;
  confluencePageId: string;
  score: "fresh" | "drifting" | "stale" | "dead";
  staleDays: number;
  spaceKey: string;
  spaceName: string;
  matchId: string | null;
  matchStatus: MatchStatus | null;
  repoName: string | null;
  siteUrl: string;
  docLastUpdatedAt: string | null;
  codeLastChangedAt: string | null;
  computedAt: string;
  isAiGenerated: boolean;
  isDraft: boolean;
  relatedCommits: Array<{
    sha: string;
    message: string;
    author: string;
    date: string;
    repoName: string;
  }>;
  ownerTeams: string[];
  codeownersStatus?: "covered" | "no_match" | "no_codeowners_file";
}

export interface UndocumentedService {
  id: string;
  name: string;
  fullName: string;
  language: string | null;
  serviceNodeId: string | null;
}

interface ApiFreshnessPage {
  items: ApiFreshnessItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

interface ApiFreshnessSummary {
  fresh: number;
  drifting: number;
  stale: number;
  dead: number;
}

function scoreToStatus(score: ApiFreshnessItem["score"]): FreshnessItem["status"] {
  if (score === "fresh") return "green";
  if (score === "drifting") return "yellow";
  return "red";
}

export function toFreshnessItem(item: ApiFreshnessItem): FreshnessItem {
  const confluenceUrl = item.siteUrl && item.confluencePageId && item.spaceKey
    ? `${item.siteUrl}/wiki/spaces/${item.spaceKey}/pages/${item.confluencePageId}`
    : "";
  return {
    id: item.id,
    status: item.isDraft ? "draft" : scoreToStatus(item.score),
    pageTitle: item.pageTitle,
    space: item.spaceName,
    repo: item.repoName ?? "",
    staleDays: item.staleDays ?? 0,
    lastCodeChange: item.codeLastChangedAt ?? "",
    lastDocUpdate: item.docLastUpdatedAt ?? "",
    confluenceUrl,
    commits: (item.relatedCommits ?? []).map((c) => ({
      sha: c.sha,
      message: c.message,
      author: c.author,
      date: c.date,
      filesChanged: [],
      url: "",
    })),
    ownerTeams: item.ownerTeams ?? [],
    codeownersStatus: item.codeownersStatus,
    isAiGenerated: item.isAiGenerated,
    matchId: item.matchId ?? null,
    matchStatus: item.matchStatus ?? null,
  };
}

export function useFreshnessPages(score?: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "pages", score, USE_MOCK],
    queryFn: async () => {
      if (USE_MOCK) {
        const all = fixtures as FreshnessItem[];
        if (!score) return all;
        const scoreMap: Record<string, FreshnessItem["status"]> = {
          fresh: "green", drifting: "yellow", stale: "red", dead: "red",
        };
        const target = scoreMap[score];
        return target ? all.filter((item) => item.status === target) : all;
      }
      const params = new URLSearchParams({ pageSize: "100" });
      if (score) params.set("score", score);
      const data = await api.get<ApiFreshnessPage>(`/api/v1/freshness/pages?${params}`);
      return data.items.map(toFreshnessItem);
    },
  });
}

export function useFreshnessSummary() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "summary", USE_MOCK],
    queryFn: async () => {
      if (USE_MOCK) {
        const all = fixtures as FreshnessItem[];
        return {
          fresh: all.filter((i) => i.status === "green").length,
          drifting: all.filter((i) => i.status === "yellow").length,
          stale: all.filter((i) => i.status === "red").length,
          dead: 0,
        };
      }
      return api.get<ApiFreshnessSummary>("/api/v1/freshness/summary");
    },
  });
}

export function useUndocumentedServices() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "undocumented"],
    queryFn: () =>
      api.get<{ services: UndocumentedService[] }>("/api/v1/freshness/undocumented").then((r) => r.services),
    enabled: !USE_MOCK,
  });
}

export function useRefreshFreshness() {
  const api = useApi();
  return useMutation({
    mutationFn: () => api.post<{ status: string }>("/api/v1/freshness/refresh", {}),
  });
}

export type SyncStage = "idle" | "ingesting" | "linking" | "computing" | "done";

export interface ConfluenceStatus {
  connected: boolean;
  siteUrl?: string;
  lastSyncedAt?: string;
  syncStage?: SyncStage;
  syncStartedAt?: string | null;
  syncFinishedAt?: string | null;
  syncError?: string | null;
}

export function useConfluenceLastSync(polling: boolean, intervalMs: number = 3000) {
  const api = useApi();
  return useQuery({
    queryKey: ["confluence", "status"],
    queryFn: () => api.get<ConfluenceStatus>("/api/v1/confluence/status"),
    refetchInterval: polling ? intervalMs : false,
  });
}

export const isMockFreshness = USE_MOCK;
