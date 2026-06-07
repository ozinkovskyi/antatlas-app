import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { useMe } from "./useMe";
import { computeImpactClassificationStats, nextImpactTelemetryKey } from "@/lib/freshness";
import type { FreshnessItem, FreshnessTopEvidence, MatchStatus } from "@/data/types";
import fixtures from "@/data/freshnessFixtures.json";
import coverageGapsFixtures from "@/data/coverageGapsFixtures.json";

import { isMock } from "@/lib/demoMode";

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
  // S4.1 surface (also see FreshnessItem in data/types.ts for field docs).
  transitionedAt: string | null;
  matchConfidence: number | null;
  triggerSummary: string | null;
  topEvidence: FreshnessTopEvidence;
  codeowners?: string[];
  // S5 — true when at least one DocUpdateProposal on this page is `open`.
  // Drives the green→yellow badge override in `toFreshnessItem` so the
  // dashboard cannot display "Fresh" for a page that has unaddressed drift.
  hasOpenProposal?: boolean;
  // ATL-024 — Track-B verdict from DocFreshnessState. `state="unknown"`
  // (untrusted match) suppresses the Track-A `score` bucket so the row
  // renders an explicit Unknown badge instead of a misleading "Fresh".
  // `reason` is a human one-liner used in the badge tooltip.
  state?: "fresh" | "drifting" | "stale" | "unknown" | null;
  reason?: string | null;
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

// S5 — a page with an OPEN proposal cannot honestly be "Fresh". The legacy
// `freshness_scores.score` uses a calendar bucket (≤7d = fresh) that
// doesn't know about signals already absorbed into a proposal; if we left
// the badge alone, the dashboard would say "Fresh" while the Review queue
// surfaced an unaddressed update for the same page. Promote green→yellow
// (Drifting) so the two views agree. Red/Draft pass through unchanged.
function applyOpenProposalOverride(
  base: FreshnessItem["status"],
  hasOpenProposal: boolean | undefined,
): FreshnessItem["status"] {
  if (!hasOpenProposal) return base;
  return base === "green" ? "yellow" : base;
}

export function toFreshnessItem(item: ApiFreshnessItem): FreshnessItem {
  const confluenceUrl = item.siteUrl && item.confluencePageId && item.spaceKey
    ? `${item.siteUrl}/wiki/spaces/${item.spaceKey}/pages/${item.confluencePageId}`
    : "";
  // ATL-024 — Track-B `unknown` short-circuits the Track-A score bucket
  // (which is a pure calendar gap on an untrusted match — meaningless
  // signal). Draft still wins because draft is an explicit author state,
  // not a match-trust verdict.
  const baseStatus = item.isDraft
    ? "draft"
    : item.state === "unknown"
      ? "unknown"
      : scoreToStatus(item.score);
  return {
    id: item.id,
    // M1 — `pageId` (internal ConfluencePage.id) is required for the
    // detail-panel's "Mark as updated" mutation. Without this, the
    // button silently doesn't render.
    pageId: item.pageId,
    status: applyOpenProposalOverride(baseStatus, item.hasOpenProposal),
    pageTitle: item.pageTitle,
    space: item.spaceName,
    repo: item.repoName ?? "",
    staleDays: item.staleDays ?? 0,
    lastCodeChange: item.codeLastChangedAt ?? "",
    lastDocUpdate: item.docLastUpdatedAt ?? "",
    confluenceUrl,
    // Impact-2 — derive commits from topEvidence.events so the Impact
    // column has real types + file count. filesChanged is backend-capped
    // at 20 paths per event; fileCount on Impact is the de-duped union
    // across events (see summarizeImpact in lib/freshness.ts).
    commits: (item.topEvidence?.events ?? []).map((e) => ({
      sha: e.commitSha,
      message: e.commitHeadline ?? "",
      author: e.authorLogin ?? "",
      date: e.authoredAt,
      filesChanged: e.filesChanged ?? [],
      url: e.repoFullName && e.commitSha
        ? `https://github.com/${e.repoFullName}/commit/${e.commitSha}`
        : "",
      // P1.1 — propagate server-parsed commit kind. Pill rendering uses
      // this in preference to re-parsing the message.
      commitKind: e.commitKind ?? null,
    })),
    isAiGenerated: item.isAiGenerated,
    matchId: item.matchId ?? null,
    matchStatus: item.matchStatus ?? null,
    // S4.2 — pass through the new dashboard-row fields.
    transitionedAt: item.transitionedAt ?? null,
    matchConfidence: item.matchConfidence ?? null,
    triggerSummary: item.triggerSummary ?? null,
    topEvidence: item.topEvidence ?? { events: [], signals: [] },
    codeowners: item.codeowners,
    // ATL-024 — Track-B passthrough. `state` mirrors the field that drove
    // `baseStatus` for `unknown` rows; `stateReason` powers the tooltip.
    // Both nullable so non-MCP-ready data (older API rows) remains valid.
    state: item.state ?? null,
    stateReason: item.reason ?? null,
  };
}

// ATL-026 — Hook return shape carries the server's total + hasMore so
// the table can honestly surface "Showing X of N" instead of silently
// truncating at the hardcoded pageSize. Callers destructure
// `items` for the row list; `total` drives the banner.
export interface FreshnessPagesResult {
  items: FreshnessItem[];
  total: number;
  hasMore: boolean;
}

export function useFreshnessPages(score?: string) {
  const api = useApi();
  return useQuery<FreshnessPagesResult>({
    queryKey: ["freshness", "pages", score, isMock()],
    queryFn: async (): Promise<FreshnessPagesResult> => {
      if (isMock()) {
        const all = fixtures as FreshnessItem[];
        if (!score) return { items: all, total: all.length, hasMore: false };
        const scoreMap: Record<string, FreshnessItem["status"]> = {
          fresh: "green", drifting: "yellow", stale: "red", dead: "red",
        };
        const target = scoreMap[score];
        const filtered = target ? all.filter((item) => item.status === target) : all;
        return { items: filtered, total: filtered.length, hasMore: false };
      }
      const params = new URLSearchParams({ pageSize: "100" });
      if (score) params.set("score", score);
      const data = await api.get<ApiFreshnessPage>(`/api/v1/freshness/pages?${params}`);
      // The server's `total` is the count AFTER `score` filtering, so a
      // "Showing 100 of N" banner is accurate for the user's current
      // view — not misleading them about the unfiltered corpus size.
      return {
        items: data.items.map(toFreshnessItem),
        total: data.total,
        hasMore: data.hasMore,
      };
    },
  });
}

export function useFreshnessSummary() {
  const api = useApi();
  return useQuery({
    queryKey: ["freshness", "summary", isMock()],
    queryFn: async () => {
      if (isMock()) {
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
    queryKey: ["freshness", "undocumented", isMock()],
    queryFn: () => {
      if (isMock()) return coverageGapsFixtures as UndocumentedService[];
      return api
        .get<{ services: UndocumentedService[] }>("/api/v1/freshness/undocumented")
        .then((r) => r.services);
    },
  });
}

// Mock-mode refresh state. Click → records the click time so the polled
// confluence status hook below can flip through ingesting → linking →
// computing → done over ~3s. The freshness queries are also invalidated so
// the table appears to "refresh" once the cycle completes.
let mockRefreshClickedAt: number | null = null;
let mockLastFinishedAt = "2026-05-06T07:58:14Z";

export function useRefreshFreshness() {
  const api = useApi();
  return useMutation({
    mutationFn: async () => {
      if (isMock()) {
        mockRefreshClickedAt = Date.now();
        return { status: "ok" };
      }
      return api.post<{ status: string }>("/api/v1/freshness/refresh", {});
    },
  });
}

// M1 — explicit "Mark as updated" attestation. Use after editing +
// publishing in Confluence to flip the row to Fresh without waiting
// for a webhook (which isn't auto-wired today). Bumps lastUpdatedAt
// server-side + triggers a targeted COMPUTE_FRESHNESS. The next
// Confluence ingest will overwrite lastUpdatedAt with Confluence's
// real revision timestamp — if you didn't actually edit, the page
// falls back to its prior state on next sync. Attestation by design.
//
// 2026-05-21 — added the optimistic-mutation pattern. The API bumps
// lastUpdatedAt synchronously but enqueues COMPUTE_FRESHNESS, so the
// onSettled refetch races the worker and returns the still-stale
// `freshness_scores.score`. Without the optimistic write, the user
// clicks "Mark as updated" → sees the row stay Critical → confused.
// Mirrors `useApproveProposal`'s optimistic+rollback pattern
// (hooks/useProposals.ts:119-156).
export function useMarkPageUpdated() {
  const api = useApi();
  const qc = useQueryClient();
  type Snapshot = Array<[unknown, FreshnessItem[] | undefined]>;
  return useMutation<
    { status: string; lastUpdatedAt: string },
    Error,
    string,
    { snapshot: Snapshot } | undefined
  >({
    mutationFn: async (pageId: string) => {
      if (isMock()) return { status: "marked_updated", lastUpdatedAt: new Date().toISOString() };
      return api.post<{ status: string; lastUpdatedAt: string }>(
        `/api/v1/freshness/pages/${pageId}/mark-updated`,
        {},
      );
    },
    onMutate: async (pageId: string) => {
      // Halt in-flight refetches so they can't overwrite our optimistic
      // write before the user even sees it.
      await qc.cancelQueries({ queryKey: ["freshness", "pages"] });
      // Snapshot every cached list so we can roll back on error.
      const snapshot = qc.getQueriesData<FreshnessItem[]>({ queryKey: ["freshness", "pages"] });
      // Write the post-mark-updated shape into every list. Drafts
      // intentionally stay as 'draft' — the optimistic promotion is
      // green-only.
      const nowIso = new Date().toISOString();
      qc.setQueriesData<FreshnessItem[]>({ queryKey: ["freshness", "pages"] }, (rows) =>
        rows?.map((r) =>
          r.pageId === pageId
            ? {
                ...r,
                status: r.status === "draft" ? "draft" : "green",
                staleDays: 0,
                commits: [],
                triggerSummary: null,
                topEvidence: { events: [], signals: [] },
                lastDocUpdate: nowIso,
              }
            : r,
        ),
      );
      return { snapshot };
    },
    onError: (_err, _pageId, ctx) => {
      // Roll back every list we touched.
      if (ctx?.snapshot) {
        for (const [key, prev] of ctx.snapshot) {
          qc.setQueryData(key as readonly unknown[], prev);
        }
      }
    },
    onSettled: () => {
      // Eventually reconcile with the server — by now the worker has
      // either drained or we'll get the truth on the next focus.
      //
      // Win #27 — also schedule delayed re-invalidations at +3s and
      // +10s. The mark-updated endpoint bumps lastUpdatedAt
      // synchronously, but the triggered COMPUTE_FRESHNESS job is
      // async (typically lands in 1-3s, sometimes up to 10s under
      // load). Without these later invalidations, the immediate
      // refetch returns the SERVER state before the recompute lands,
      // clobbering the optimistic write — counters + topEvidence
      // pop back to non-zero until the user manually refreshes.
      qc.invalidateQueries({ queryKey: ["freshness"] });
      setTimeout(() => qc.invalidateQueries({ queryKey: ["freshness"] }), 3_000);
      setTimeout(() => qc.invalidateQueries({ queryKey: ["freshness"] }), 10_000);
    },
  });
}

// P1 cancel (2026-05-14): cooperative cancellation for an in-flight
// refresh. The endpoint flips syncCancelRequestedAt; the worker reads
// it at chunk boundaries and bails before the next chunk. Frontend
// invalidates the status query so the spinner reflects "Cancelling…"
// immediately while the worker finishes its current step.
export function useCancelRefresh() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (isMock()) return { status: "cancel_requested" };
      return api.post<{ status: string; requestedAt?: string }>(
        "/api/v1/freshness/refresh/cancel",
        {},
      );
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["confluence", "status"] });
    },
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

// P2.1 (2026-05-14) — impact-classification telemetry. Fires once per
// distinct (orgId, dataset) tuple so React re-renders don't spam the
// console / metric pipeline. Dedupes via a ref keyed on
// (orgId, totalCommits, otherCount) — when the underlying data changes
// meaningfully, the key changes and we emit again.
//
// CURRENT BEHAVIOR: emits to `console.info` with a clearly-tagged
// prefix so pilot dogfooders see the number in browser DevTools. NO PII
// in the payload (just counts + orgId).
//
// FOLLOW-UP: wire to `mixpanel.track("impact.classification", payload)`
// once `mixpanel-browser` lands in antatlas-app (separate PR, needs
// privacy review). The shape here matches the spec in
// docs/backlog/impact-commit-type-flow-audit.md P2.1.
export function useImpactClassificationTelemetry(
  items: FreshnessItem[] | undefined,
): void {
  const me = useMe();
  const lastFireRef = useRef<string>("");

  useEffect(() => {
    if (!items || items.length === 0) return;
    const stats = computeImpactClassificationStats(items);
    const orgId = me.data?.org.id ?? "unknown";
    // Dedup contract lives in nextImpactTelemetryKey (pure helper).
    // Returns null when we should skip; the new key otherwise.
    const key = nextImpactTelemetryKey(orgId, stats, lastFireRef.current);
    if (key === null) return;
    lastFireRef.current = key;
    // TODO(P2.1 wiring): replace with mixpanel.track when the client
    // is added. Keep the event name + payload shape stable so the
    // swap is mechanical.
    // eslint-disable-next-line no-console
    console.info("[telemetry] impact.classification", {
      orgId,
      totalCommits: stats.totalCommits,
      otherCount: stats.otherCount,
      otherPct: stats.otherPct,
    });
  }, [items, me.data?.org.id]);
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

// Sprint item 1 — structured warnings the worker accumulates when individual
// spaces / pages fail mid-sync but the overall run completes. The `kind`
// discriminator lets the toast render category-specific copy.
export type SyncPartialError =
  | { kind: "space_list_pages"; spaceKey: string; spaceId: string; message: string }
  | { kind: "page_content_fetch"; pageId: string; spaceKey: string; message: string };

export interface ConfluenceStatus {
  connected: boolean;
  siteUrl?: string;
  lastSyncedAt?: string;
  syncStage?: SyncStage;
  syncStartedAt?: string | null;
  syncFinishedAt?: string | null;
  syncError?: string | null;
  syncErrorSummary?: SyncPartialError[] | null;
  // Populated by the worker's runWithOrgLock onDropped callback when a
  // refresh job is silently dropped after exhausting lock-busy retries.
  // The frontend renders a "Refresh dropped" banner with a Retry CTA when
  // these are set. Cleared by the next successful refresh claim.
  syncDroppedAt?: string | null;
  syncDroppedReason?: string | null;
  // P1 progress + cancel (2026-05-14): published by ingestConfluence so
  // the UI can render "Ingesting 14/26 pages" instead of a binary
  // spinner. Both NULL when no refresh is in flight. `syncPageProcessed`
  // bumps after each chunk of pages completes.
  syncPageTotal?: number | null;
  syncPageProcessed?: number | null;
  // Cancellation primitive: set by POST /freshness/refresh/cancel; the
  // worker reads it at chunk boundaries and bails before the next chunk.
  // When non-null, the UI shows "Cancelling…" until syncStage flips to
  // "cancelled".
  syncCancelRequestedAt?: string | null;
  // A6 — connector attribution. Both ids may be null on pre-A4 rows; UI
  // renders "Unknown" then. `lastTokenRefreshAt` is wall-clock of the
  // last OAuth completion (distinct from row `updatedAt`).
  originallyConnectedByClerkUserId?: string | null;
  lastRefreshedByClerkUserId?: string | null;
  lastTokenRefreshAt?: string | null;
}

function buildMockConfluenceStatus(): ConfluenceStatus {
  const base = {
    connected: true,
    siteUrl: "https://acme.atlassian.net",
    syncError: null as string | null,
  };
  if (mockRefreshClickedAt == null) {
    return {
      ...base,
      lastSyncedAt: mockLastFinishedAt,
      syncStage: "idle",
      syncStartedAt: null,
      syncFinishedAt: mockLastFinishedAt,
    };
  }
  const elapsedMs = Date.now() - mockRefreshClickedAt;
  const startedAtIso = new Date(mockRefreshClickedAt).toISOString();

  if (elapsedMs < 900) {
    return { ...base, lastSyncedAt: mockLastFinishedAt, syncStage: "ingesting", syncStartedAt: startedAtIso, syncFinishedAt: mockLastFinishedAt };
  }
  if (elapsedMs < 1800) {
    return { ...base, lastSyncedAt: mockLastFinishedAt, syncStage: "linking", syncStartedAt: startedAtIso, syncFinishedAt: mockLastFinishedAt };
  }
  if (elapsedMs < 2700) {
    return { ...base, lastSyncedAt: mockLastFinishedAt, syncStage: "computing", syncStartedAt: startedAtIso, syncFinishedAt: mockLastFinishedAt };
  }
  // Refresh complete — bump finishedAt so the optimistic guard sees a NEW
  // timestamp and clears. Persist for subsequent polls until the next click.
  const newFinishedAt = new Date(mockRefreshClickedAt + 2700).toISOString();
  mockLastFinishedAt = newFinishedAt;
  return {
    ...base,
    lastSyncedAt: newFinishedAt,
    syncStage: "done",
    syncStartedAt: startedAtIso,
    syncFinishedAt: newFinishedAt,
    // Mock-mode demonstrates the partial-warnings code path on every cycle's
    // `done` tick. Real backend NULL-clears this on a clean run, so this is
    // intentional sample data for demo / screenshot purposes only.
    syncErrorSummary: [
      { kind: "space_list_pages", spaceId: "demo-1", spaceKey: "DEMO", message: "Demo: rate limited (429)" },
    ],
  };
}

// Sprint item 5 — predicate exported for unit-test coverage. Single source of
// truth for "is the worker pipeline mid-flight". A stage in this set means a
// downstream BullMQ job is still doing work the user is watching for; the UI
// should poll fast (1s) regardless of optimistic state.
export function isPipelineActiveStage(stage: SyncStage | undefined | null): boolean {
  return stage === "ingesting" || stage === "linking" || stage === "computing";
}

// Refetch-interval factory used as TanStack Query's `refetchInterval`. Factored
// out so it's directly unit-testable without a full QueryClient harness.
// Returns 1000 (fast poll) while any pipeline stage is active; otherwise the
// caller-provided idleIntervalMs. Shape matches TanStack's function-form
// refetchInterval: receives a `query`-like object with `.state.data`.
export function computeConfluenceRefetchInterval(
  idleIntervalMs: number,
  query: { state: { data: ConfluenceStatus | undefined } },
): number {
  return isPipelineActiveStage(query.state.data?.syncStage) ? 1000 : idleIntervalMs;
}

export function useConfluenceLastSync(polling: boolean, intervalMs: number = 3000) {
  const api = useApi();
  return useQuery<ConfluenceStatus>({
    queryKey: ["confluence", "status", isMock()],
    queryFn: () => {
      if (isMock()) return buildMockConfluenceStatus();
      return api.get<ConfluenceStatus>("/api/v1/confluence/status");
    },
    // Fast-poll (1s) while the backend pipeline is mid-flight. The caller-
    // provided intervalMs (FreshnessPage uses 5s for idle, 1s for optimistic)
    // only matters when NO active stage is reported. Previously the interval
    // dropped to 5s the moment the worker entered `linking`, even though
    // scoring could still be running — the table looked stale.
    refetchInterval: polling
      ? (query) => computeConfluenceRefetchInterval(intervalMs, query)
      : false,
  });
}

// S1.2 — symmetric to Confluence's surface above. Pulls `lastSyncedAt`
// (MAX of Repository.lastSyncedAt across the org) + the currently-active
// org-scoped syncJob's progress. Powers the GitHub stepper on the
// Freshness page and the dual-timestamp tooltip on the Refresh button.
//
// S5 — `analyzing` is true when `activeJob` has finished (sync_job marked
// done by ingestRepos) but the post-ingest chain still has work pending
// across github-ingestion / architecture-build / llm-analysis /
// freshness-computation. Without this flag the dashboard would show
// "Sync complete" before any proposals are visible in the Review queue.
export interface GitHubLastSyncStatus {
  connected: boolean;
  lastSyncedAt?: string | null;
  activeJob?: { progress: number; startedAt: string } | null;
  analyzing?: boolean;
}
export function useGitHubLastSync(polling: boolean) {
  const api = useApi();
  return useQuery<GitHubLastSyncStatus>({
    queryKey: ["github", "last-sync", isMock()],
    queryFn: () => {
      if (isMock()) return { connected: true, lastSyncedAt: null, activeJob: null, analyzing: false };
      return api.get<GitHubLastSyncStatus>("/api/v1/github/last-sync");
    },
    // Fast-poll (3s) while either an ingest job is active OR the
    // downstream chain is analyzing (proposals could appear any
    // second); 30s idle. Same cadence as the Confluence variant —
    // keeps audit-row pressure bounded.
    refetchInterval: polling
      ? (query) => {
          const data = query.state.data;
          if (data?.activeJob != null) return 3000;
          if (data?.analyzing) return 3000;
          return 30_000;
        }
      : false,
  });
}

// S3.4 + S5 — worker liveness surface. The backend's
// GET /api/v1/health/worker returns the API's own identity + the
// worker's most recent heartbeat (or null if the worker is down,
// the redis key TTL'd out, or the record is malformed).
export interface ApiHealthRecord {
  pid: number;
  gitSha: string;
  startedAt: string;
}
export interface WorkerHealthRecord {
  pid: number;
  gitSha: string;
  bootedAt: string;
  lastHeartbeatAt: string;
  lastJobCompletedAt: string | null;
  waitingCount: number;
}
export interface WorkerHealthResponse {
  api: ApiHealthRecord;
  /** @deprecated use `workers[]` when present. Kept = `workers[0] ?? null` by the API for back-compat. */
  worker: WorkerHealthRecord | null;
  // ISO timestamp of when api.gitSha first diverged from worker.gitSha
  // in the current episode. null while in sync OR worker is offline.
  // Drives the dashboard's 🟡→🔴 escalation when skew persists past
  // SKEW_ESCALATE_AFTER_MS (currently 10 min) — operator-visible
  // signal that the auto-recovery watchdog isn't catching up.
  skewSince?: string | null;
  /** Per-pid live worker records. Optional for back-compat with older
   *  API builds — treat undefined the same as a single-element array
   *  containing `worker`. */
  workers?: WorkerHealthRecord[];
  /** True when ≥2 worker processes are alive. */
  multiWorker?: boolean;
  /** True when ≥2 workers exist AND they're on distinct gitShas —
   *  the orphan round-robin hazard. */
  workerShaSkew?: boolean;
}
// Poll cadence (5s) is tighter than the worker's 30s heartbeat so
// the "Worker offline" pill appears within ~5s of a heartbeat TTL
// expiry — instead of up to 30s. Network cost: one tiny JSON
// payload over a 5s cycle; acceptable per the existing
// useConfluenceLastSync 3s cadence in the same component.
export function useWorkerHealth(intervalMs: number = 5_000) {
  const api = useApi();
  return useQuery<WorkerHealthResponse>({
    queryKey: ["health", "worker", isMock()],
    queryFn: () => {
      if (isMock()) {
        // Mock mode never has a real worker — surface a fake-alive
        // record so demo UIs don't show an "offline" pill that
        // would confuse the audience.
        const now = new Date().toISOString();
        const workerRec = {
          pid: 0,
          gitSha: "mock000",
          bootedAt: now,
          lastHeartbeatAt: now,
          lastJobCompletedAt: null,
          waitingCount: 0,
        };
        return Promise.resolve({
          api: { pid: 0, gitSha: "mock000", startedAt: now },
          worker: workerRec,
          workers: [workerRec],
          multiWorker: false,
          workerShaSkew: false,
          skewSince: null,
        });
      }
      return api.get<WorkerHealthResponse>("/api/v1/health/worker");
    },
    refetchInterval: intervalMs,
  });
}

// Re-export so consumers (SummaryBar's "demo data" badge) react to demo
// sessions started at runtime — not just the build-time env var.
export { isMock as isMockFreshness } from "@/lib/demoMode";
