import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import type {
  DismissCategory,
  DocProposalStatus,
  DocUpdateProposal,
  DocUpdateProposalDetail,
} from "@/data/types";
import proposalsFixtures from "@/data/proposalsFixtures.json";

import { isMock } from "@/lib/demoMode";
const proposalsByMatchId = proposalsFixtures as Record<string, DocUpdateProposal[]>;

interface ListResponse {
  proposals: DocUpdateProposal[];
}

// Win #19 — how long after a proposal is created we keep polling for its
// draft. Drafter wall-time is 14-90s today; 10min is generous and covers
// retry-in-flight cases without polling forever on a truly dead worker.
const DRAFT_PENDING_WINDOW_MS = 10 * 60_000;
const DRAFT_POLL_INTERVAL_MS = 5_000;

export function useProposals(
  params: { matchId?: string | null; status?: DocProposalStatus; assignedTo?: "me" } = {},
) {
  const api = useApi();
  const { matchId, status = "open", assignedTo } = params;
  return useQuery({
    queryKey: ["proposals", { matchId: matchId ?? null, status, assignedTo: assignedTo ?? null }, isMock()],
    queryFn: async () => {
      if (isMock()) {
        const all = matchId ? (proposalsByMatchId[matchId] ?? []) : [];
        return all.filter((p) => p.status === status);
      }
      const qs = new URLSearchParams({ status });
      if (matchId) qs.set("matchId", matchId);
      // B14 — `?assignedTo=me` narrows the list to Champion-owned proposals.
      if (assignedTo === "me") qs.set("assignedTo", "me");
      const res = await api.get<ListResponse>(`/api/v1/proposals?${qs.toString()}`);
      return res.proposals;
    },
    enabled: matchId !== null,
    // Win #19 — auto-refresh the list while ANY proposal is mid-draft so
    // the per-row spinner + Approve button auto-reveal as drafts settle.
    // Stops polling when every proposal has either drafted (draftedAt
    // set) or abstained (draftError set), OR when the pending proposal
    // is older than DRAFT_PENDING_WINDOW_MS (worker probably dead;
    // user can hit Retry to manually re-enqueue — Win #20).
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      const now = Date.now();
      const hasFreshPending = list.some(
        (p) =>
          p.draftedAt === null &&
          p.draftError === null &&
          now - new Date(p.createdAt).getTime() < DRAFT_PENDING_WINDOW_MS,
      );
      return hasFreshPending ? DRAFT_POLL_INTERVAL_MS : false;
    },
  });
}

// Win #20 — manual re-enqueue when the drafter appears stalled. Hits
// the org-scoped API endpoint; invalidates the proposals list cache so
// the row immediately reverts to "Generating…" (draft fields cleared
// server-side) and the polling from useProposals picks up the new run.
interface RetryDraftInput {
  id: string;
}

export function useRetryProposalDraft() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: RetryDraftInput) =>
      api.post<{ status: "retry_enqueued" }>(`/api/v1/proposals/${id}/retry-draft`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
    },
  });
}

// F3 (E1) — detail view used by the diff renderer. Lazy-fetches a single
// proposal with `draftBody` + `currentBody` (Confluence body, fetched
// ephemerally on the backend; never persisted by the API route).
//
// `enabled` is gated externally — the typical caller `useProposalDetail(id)`
// receives an explicit truthy `id` from the UI when the diff panel opens.
export function useProposalDetail(id: string | null) {
  const api = useApi();
  return useQuery<DocUpdateProposalDetail | null>({
    queryKey: ["proposal-detail", id, isMock()],
    enabled: !!id,
    queryFn: async () => {
      if (!id) return null;
      if (isMock()) return buildMockDetail(id);
      return api.get<DocUpdateProposalDetail>(`/api/v1/proposals/${id}`);
    },
  });
}

// Mock detail envelope assembled from the list fixture. The mock supplies
// placeholder XHTML for currentBody + draftBody so the diff component has
// something to render in demo mode — these are deliberately NOT realistic
// customer content (per E1 trust verify).
function buildMockDetail(id: string): DocUpdateProposalDetail {
  const all = Object.values(proposalsByMatchId).flat() as DocUpdateProposal[];
  const proposal = all.find((p) => p.id === id) ?? null;
  if (!proposal) {
    return {
      proposal: {} as DocUpdateProposal,
      draftBody: null,
      currentBody: null,
      currentBodyError: "mock-not-found",
    };
  }
  return {
    proposal,
    draftBody:
      proposal.draftError === null
        ? "<h2>Mock drafted body</h2><p>Replace this with the real Claude output.</p>"
        : null,
    currentBody: "<h2>Mock current body</h2><p>This is a placeholder, not real content.</p>",
    currentBodyError: null,
  };
}

interface DismissInput {
  id: string;
  reason: string;
  category?: DismissCategory;
}

export function useDismissProposal() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason, category }: DismissInput) =>
      api.post<DocUpdateProposal>(`/api/v1/proposals/${id}/dismiss`, { reason, category }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
    },
  });
}

interface ApproveInput {
  id: string;
}

interface ApproveResponse {
  applying: true;
  writebackEnabled: boolean;
}

// F3 (E1) — approve a proposal. Optimistic flip to `status='applying'` so
// the row's spinner appears instantly; rollback on error. List + detail
// caches are both touched so the user sees consistent state regardless of
// which view they're on.
export function useApproveProposal() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: ApproveInput) =>
      api.post<ApproveResponse>(`/api/v1/proposals/${id}/approve`, {}),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ["proposals"] });
      await qc.cancelQueries({ queryKey: ["proposal-detail", id] });

      // Snapshot for rollback.
      const listSnapshots = qc.getQueriesData<DocUpdateProposal[]>({ queryKey: ["proposals"] });
      const detailSnapshot = qc.getQueryData<DocUpdateProposalDetail>([
        "proposal-detail",
        id,
        isMock(),
      ]);

      // Optimistic update on every cached list that contains this proposal.
      // Win #27 — the Suggested Updates section filters by status="open".
      // Approving moves the proposal to "applying" (and eventually
      // "applied"), so it should disappear from the open list IMMEDIATELY.
      // Previously we just mapped the status field, leaving the proposal
      // visible with an "applying" badge until the refetch landed — and
      // if the writeback was slow, the section sat stale for minutes.
      // Now: drop it from open-status lists, keep the status flip on
      // non-open lists so detail panels that look across statuses are
      // still consistent.
      qc.setQueriesData<DocUpdateProposal[]>({ queryKey: ["proposals"] }, (rows) => {
        if (!rows) return rows;
        const updated = rows.map((p) =>
          p.id === id ? { ...p, status: "applying", applyingAt: new Date().toISOString() } : p,
        );
        // Best-effort: if every remaining row matches "open" status the
        // cache is the open list; drop the now-applying row.
        const looksLikeOpenList = updated.every((p) => p.id === id || p.status === "open");
        return looksLikeOpenList ? updated.filter((p) => p.id !== id) : updated;
      });
      // Optimistic update on the detail view if it's cached.
      if (detailSnapshot?.proposal) {
        qc.setQueryData<DocUpdateProposalDetail>(["proposal-detail", id, isMock()], {
          ...detailSnapshot,
          proposal: {
            ...detailSnapshot.proposal,
            status: "applying",
            applyingAt: new Date().toISOString(),
          },
        });
      }

      return { listSnapshots, detailSnapshot };
    },
    onError: (_err, { id }, context) => {
      // Rollback both list + detail caches on failure.
      context?.listSnapshots?.forEach(([key, value]) => qc.setQueryData(key, value));
      if (context?.detailSnapshot) {
        qc.setQueryData(["proposal-detail", id, isMock()], context.detailSnapshot);
      }
    },
    onSettled: (_data, _err, { id }) => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
      qc.invalidateQueries({ queryKey: ["proposal-detail", id] });
      // 2026-05-21 — the writeback worker eventually bumps
      // ConfluencePage.lastUpdatedAt + recomputes freshness for the
      // page this proposal targets. Without an invalidate here the
      // freshness row stays Critical even after the publish succeeds.
      // First invalidate runs NOW so the row is marked stale (it'll
      // refetch on next focus). The deferred invalidate at +5s fires
      // again so even a focused tab catches up after the worker
      // typically finishes (2-10s for the Confluence round-trip).
      qc.invalidateQueries({ queryKey: ["freshness"] });
      setTimeout(() => {
        qc.invalidateQueries({ queryKey: ["freshness"] });
      }, 5_000);
    },
  });
}
