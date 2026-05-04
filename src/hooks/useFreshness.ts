import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
}

// P3 — coverage gap discriminator. Phase 1 plumbs a single literal
// (`repo`); the union enumerates every kind on the roadmap so callers
// branching on `kind` get exhaustive checks now and don't need to touch
// the type when subsequent phases land. The Undocumented page surfaces
// the badge once there are ≥2 kinds in the wild.
export type CoverageGapKind = "repo" | "spec" | "space" | "service_node";

// P3 — Coverage gaps space-row sub-typing. Two structurally distinct
// flavors of "uncovered space" so the UI can render different verbs
// without conflating with the Review queue's match-level triage:
//
//   • `structural` — no DocCodeMatch rows on any page in the space
//     (or all are terminal). Operator's job: dismiss / generate /
//     link manually. Verb on the row: "Open in Confluence".
//   • `triage_backlog` — at least one page has unmapped/needs_review
//     matches. The actual triage work lives on the Review queue;
//     the row's verb cross-links there: "Review N matches".
export type CoverageGapFlavor = "structural" | "triage_backlog";

export interface UndocumentedService {
  kind: CoverageGapKind;
  id: string;
  name: string;
  fullName: string;
  language: string | null;
  serviceNodeId: string | null;
  // Space-specific. Populated only when kind='space'; the frontend
  // composes the "Open in Confluence" URL from siteUrl + spaceKey,
  // matching the pattern the freshness/pages endpoint already uses.
  spaceKey?: string | null;
  siteUrl?: string | null;
  // Space-row sub-typing. Always populated when kind='space'.
  flavor?: CoverageGapFlavor;
  // For 'triage_backlog' rows: count of unmapped+needs_review matches
  // in the space. Drives the row's badge ("4 to review") and the
  // deeplink target's expected result count.
  pendingMatchCount?: number;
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
    commits: [],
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

// Item 2 — coverage gap dismiss/undismiss. Both mutations invalidate
// the listing on success so the row leaves/re-enters the table without
// a manual refresh.

export function useDismissCoverageGap() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: CoverageGapKind; subjectId: string; reason?: string }) =>
      api.post<{ status: string }>("/api/v1/freshness/coverage-gaps/dismiss", input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
    },
  });
}

export function useUndismissCoverageGap() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: CoverageGapKind; subjectId: string }) =>
      api.del<{ status: string }>(
        `/api/v1/freshness/coverage-gaps/dismiss/${input.kind}/${encodeURIComponent(input.subjectId)}`,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
    },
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
