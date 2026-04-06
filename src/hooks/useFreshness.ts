import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { FreshnessItem } from "@/data/types";
import fixtures from "@/data/freshnessFixtures.json";

const USE_MOCK = import.meta.env.VITE_USE_MOCK_FRESHNESS === "true";

interface ApiFreshnessItem {
  id: string;
  pageId: string;
  pageTitle: string;
  confluencePageId: string;
  score: "fresh" | "drifting" | "stale" | "dead";
  staleDays: number;
  spaceKey: string;
  spaceName: string;
  repoName: string | null;
  siteUrl: string;
  docLastUpdatedAt: string | null;
  codeLastChangedAt: string | null;
  computedAt: string;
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

function toFreshnessItem(item: ApiFreshnessItem): FreshnessItem {
  const confluenceUrl = item.siteUrl && item.confluencePageId
    ? `${item.siteUrl}/wiki/pages/${item.confluencePageId}`
    : "";
  return {
    id: item.id,
    status: scoreToStatus(item.score),
    pageTitle: item.pageTitle,
    space: item.spaceName,
    repo: item.repoName ?? "",
    staleDays: item.staleDays ?? 0,
    lastCodeChange: item.codeLastChangedAt ?? "",
    lastDocUpdate: item.docLastUpdatedAt ?? "",
    confluenceUrl,
    commits: [],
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

export interface NeedsReviewItem {
  id: string;
  title: string;
  repoName: string | null;
  repoFullName: string | null;
  language: string | null;
  serviceNodeId: string | null;
  confluencePageId: string | null;
  spaceKey: string | null;
  spaceName: string | null;
  siteUrl: string;
  generatedAt: string | null;
}

export function useNeedsReviewDocs() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "needs-review"],
    queryFn: () =>
      api.get<{ items: NeedsReviewItem[] }>("/api/v1/freshness/needs-review").then((r) => r.items),
    enabled: !USE_MOCK,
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

export const isMockFreshness = USE_MOCK;
