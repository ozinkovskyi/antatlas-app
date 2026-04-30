import { useQuery, useMutation, useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useApi } from "./useApi";
import type { FreshnessItem, MatchStatus } from "@/data/types";
import fixtures from "@/data/freshnessFixtures.json";

// Server-side pagination size. The API caps total = items.length per request;
// this controls how aggressively we paginate. Trade-off: smaller = faster
// first paint + more network round-trips on scroll; larger = fewer requests
// but heavier first response. 50 matches the API default and is the smallest
// page that still amortizes the trust-gate JOIN well (measured on dev fixture).
export const FRESHNESS_PAGE_SIZE = 50;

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
  reason: string | null;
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
    reason: item.reason ?? null,
  };
}

interface FreshnessPagesResult {
  items: FreshnessItem[];
  fetchNextPage: () => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isLoading: boolean;
}

export function useFreshnessPages(score?: string): FreshnessPagesResult {
  const api = useApi();
  const query = useInfiniteQuery({
    queryKey: ["freshness", "pages", score, USE_MOCK],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      if (USE_MOCK) {
        // Mock returns the full fixture in a single page — keeps the demo
        // dataset behavior identical to before.
        const all = fixtures as FreshnessItem[];
        const filtered = !score
          ? all
          : (() => {
              const scoreMap: Record<string, FreshnessItem["status"]> = {
                fresh: "green",
                drifting: "yellow",
                stale: "red",
                dead: "red",
              };
              const target = scoreMap[score];
              return target ? all.filter((item) => item.status === target) : all;
            })();
        return {
          items: filtered,
          page: pageParam,
          hasMore: false,
        };
      }
      const params = new URLSearchParams({
        pageSize: String(FRESHNESS_PAGE_SIZE),
        page: String(pageParam),
      });
      if (score) params.set("score", score);
      const data = await api.get<ApiFreshnessPage>(`/api/v1/freshness/pages?${params}`);
      return {
        items: data.items.map(toFreshnessItem),
        page: data.page,
        hasMore: data.hasMore,
      };
    },
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
  });

  const items = useMemo<FreshnessItem[]>(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  );

  return {
    items,
    fetchNextPage: () => {
      void query.fetchNextPage();
    },
    hasNextPage: query.hasNextPage ?? false,
    isFetchingNextPage: query.isFetchingNextPage,
    isLoading: query.isLoading,
  };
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

export type SyncStage = "idle" | "ingesting" | "linking" | "computing" | "done";

// Mirrors `routes/freshness.ts` POST /api/v1/freshness/refresh response shape.
// `refresh_started` (202): we successfully claimed the queue and enqueued.
// `already_running` (200): another process holds the claim — startedAt/stage
// describe that in-flight run so the UI can tell the user *when* it started.
export interface RefreshFreshnessResponse {
  status: "refresh_started" | "already_running";
  startedAt?: string | null;
  stage?: SyncStage | null;
}

export function useRefreshFreshness() {
  const api = useApi();
  return useMutation({
    mutationFn: () => api.post<RefreshFreshnessResponse>("/api/v1/freshness/refresh", {}),
  });
}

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

const ACTIVE_SYNC_STAGES: ReadonlySet<SyncStage> = new Set(["ingesting", "linking", "computing"]);

// Derived flag: true while the backend reports an active sync stage. Pages
// that have their own optimistic-click state should OR this with that state;
// pages that just need "is something running right now?" can use this alone.
export function useFreshnessIsRefreshing(intervalMs: number = 5000): boolean {
  const { data } = useConfluenceLastSync(true, intervalMs);
  const stage = data?.syncStage;
  return !!stage && ACTIVE_SYNC_STAGES.has(stage);
}

export const isMockFreshness = USE_MOCK;
