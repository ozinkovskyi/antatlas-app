import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type { FreshnessItem } from "@/data/types";

interface ApiFreshnessItem {
  id: string;
  pageId: string;
  pageTitle: string;
  confluencePageId: string;
  score: "fresh" | "drifting" | "stale" | "dead";
  staleDays: number;
  spaceKey: string;
  spaceName: string;
  docLastUpdatedAt: string | null;
  codeLastChangedAt: string | null;
  computedAt: string;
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
  return {
    id: item.id,
    status: scoreToStatus(item.score),
    pageTitle: item.pageTitle,
    space: item.spaceName,
    repo: "",
    staleDays: item.staleDays ?? 0,
    lastCodeChange: item.codeLastChangedAt ?? "",
    lastDocUpdate: item.docLastUpdatedAt ?? "",
    confluenceUrl: "",
    commits: [],
  };
}

export function useFreshnessPages(score?: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "pages", score],
    queryFn: async () => {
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
    queryKey: ["freshness", "summary"],
    queryFn: () => api.get<ApiFreshnessSummary>("/api/v1/freshness/summary"),
  });
}
