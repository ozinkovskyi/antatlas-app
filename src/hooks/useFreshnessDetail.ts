import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";

// P1.4d — typed accessor for the per-page freshness detail endpoint.
// The `evidence` block is what backs the "this is stale because…" UI list.

export type RepoChangeEventSource = "push" | "pr_merge" | "backfill";

export type SpecChangeType =
  | "endpoint_added"
  | "endpoint_removed"
  | "param_added"
  | "param_removed"
  | "param_required_added"
  | "response_shape_changed"
  | "schema_field_added"
  | "schema_field_removed"
  | "schema_field_type_changed"
  | "auth_requirement_changed";

export interface FreshnessEvidenceEvent {
  id: string;
  commitSha: string;
  ref: string;
  authorLogin: string | null;
  authoredAt: string;
  prNumber: number | null;
  source: RepoChangeEventSource;
  repoFullName: string;
}

export interface FreshnessEvidenceSignal {
  id: string;
  changeType: SpecChangeType;
  pointer: string;
  eventId: string;
  commitSha: string;
  authoredAt: string;
  authorLogin: string | null;
  prNumber: number | null;
  repoFullName: string;
}

export interface FreshnessDetail {
  id: string;
  pageId: string;
  pageTitle: string;
  confluencePageId: string;
  score: "fresh" | "drifting" | "stale" | "dead";
  state: "fresh" | "drifting" | "stale" | "unknown" | null;
  reason: string | null;
  staleDays: number;
  spaceKey: string;
  spaceName: string;
  docLastUpdatedAt: string | null;
  codeLastChangedAt: string | null;
  changeSummary: string | null;
  /** Deprecated — use `evidence` instead. Will be empty for new computes. */
  relatedCommits: unknown;
  computedAt: string;
  evidence: {
    events: FreshnessEvidenceEvent[];
    signals: FreshnessEvidenceSignal[];
    truncated: { events: boolean; signals: boolean };
  };
}

export function useFreshnessDetail(pageId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness-detail", pageId],
    enabled: !!pageId,
    queryFn: () => api.get<FreshnessDetail>(`/api/v1/freshness/pages/${pageId}`),
  });
}
