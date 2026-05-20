import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  // Git author name from the commit data. Fallback for when authorLogin is
  // null (commit's email wasn't linked to a GitHub account).
  authorName: string | null;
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
  // Normalized ≤2KB JSON fragments capturing the spec contract before and
  // after the change. Rendered side-by-side in a collapsible <details>.
  before: unknown | null;
  after: unknown | null;
  commitSha: string;
  authoredAt: string;
  authorLogin: string | null;
  authorName: string | null;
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
  computedAt: string;
  // P3.A.2 — evergreen toggle in the DetailPanel reads these. docSourceId
  // is null when the page has no DocSource yet (e.g. legacy ingest); the
  // toggle hides itself in that case.
  docSourceId: string | null;
  evergreen: boolean;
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

// P3.A.2 — toggle the per-doc evergreen flag. We invalidate the freshness
// detail query so the panel's own "Evergreen" badge re-fetches; we also
// invalidate the freshness list so the Drift column may flip back to
// "fresh" after the next computeFreshness run.
export function useToggleEvergreen() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ docSourceId, evergreen }: { docSourceId: string; evergreen: boolean }) =>
      api.put<{ id: string; evergreen: boolean }>(
        `/api/v1/settings/doc-sources/${docSourceId}/evergreen`,
        { evergreen },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["freshness-detail"] });
      queryClient.invalidateQueries({ queryKey: ["freshness"] });
    },
  });
}
