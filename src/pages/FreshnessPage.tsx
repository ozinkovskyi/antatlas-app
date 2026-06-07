import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw, AlertCircle, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import SummaryBar from "@/components/dashboard/SummaryBar";
import FreshnessTable from "@/components/dashboard/FreshnessTable";
import DetailPanel from "@/components/dashboard/DetailPanel";
import GenerateDocModal from "@/components/dashboard/GenerateDocModal";
import type { FreshnessItem } from "@/data/types";
import { useReviewState, deriveReviewState, type ReviewState } from "@/lib/reviewState";
import { useFreshnessPages, useUndocumentedServices, useRefreshFreshness, useCancelRefresh, useConfluenceLastSync, useGitHubLastSync, useImpactClassificationTelemetry, useWorkerHealth } from "@/hooks/useFreshness";
import { useQueueSummary } from "@/hooks/useMatchEvidence";
import { useDocGenerations, type DocGeneration } from "@/hooks/useDocs";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// S1.2 — compact "last sync" for the Refresh tooltip's dual-timestamp
// line. Returns "n/a" when never synced (e.g. fresh org with no GitHub
// connection or never-completed first sync). Format: "Xm ago" / "Xh
// ago" / "Xd ago" — terse enough to fit two of them on one row.
function formatLastSyncedShort(iso: string | null): string {
  if (!iso) return "n/a";
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function StageChip({ label, active, done }: { label: string; active: boolean; done: boolean }) {
  const className = done
    ? "text-success bg-success/10 border-success/20"
    : active
    ? "text-accent bg-accent/10 border-accent/30 animate-pulse"
    : "text-muted-foreground/60 bg-muted/40 border-border";
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs font-medium ${className}`}>
      {done ? "✓" : active ? "●" : "○"} {label}
    </span>
  );
}

// ── Main page ────────────────────────────────────────────────────────

export default function FreshnessPage() {
  const qc = useQueryClient();
  // Win #24 — selectedItem is DERIVED from docData by id, not stored as
  // a frozen snapshot. After Approve fires markUpdated → freshness
  // recomputes → docData refetches → the sidebar auto-reflects the new
  // freshness state (Fresh / 0 staleDays). Without this, the sidebar
  // held a stale copy and never flipped to "Documentation is up to date."
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [generateTarget, setGenerateTarget] = useState<{ serviceNodeId: string; repoName: string } | null>(null);

  const { data: apiData } = useFreshnessPages();
  const { data: queueSummary } = useQueueSummary();
  // Undocumented services power the SummaryBar pill that deeplinks to the
  // Undocumented page. The page itself owns the table + generation flow.
  const { data: undocumentedServices } = useUndocumentedServices();
  // ATL-026 — `apiData` shape changed to { items, total, hasMore } so the
  // table can render an honest "Showing X of N" banner. docData stays as
  // a FreshnessItem[] for back-compat with the dozens of derived selectors
  // below; `serverTotal` rides separately into the table.
  const docData: FreshnessItem[] = useMemo(() => apiData?.items ?? [], [apiData]);
  const serverTotal: number = apiData?.total ?? 0;
  // Win #24 — re-derive selectedItem from the latest docData snapshot
  // whenever the freshness cache refetches. Null when no row is
  // selected OR when the previously-selected row dropped out of the
  // current filter/dataset (sync deleted page, etc.).
  const selectedItem = useMemo<FreshnessItem | null>(
    () => (selectedItemId === null ? null : docData.find((i) => i.id === selectedItemId) ?? null),
    [docData, selectedItemId],
  );
  // Win #32 — defer the post-Approve panel close until the doc's
  // freshness chip actually flips to fresh. Without this, the panel
  // disappears synchronously on click and the chip transition (1-10s
  // later, after writeback + COMPUTE_FRESHNESS) produces a visible UI
  // jump. We hold the panel open and observe `selectedItem.status`;
  // when it becomes "green" for the pending id, we close.
  const [pendingApproveItemId, setPendingApproveItemId] = useState<string | null>(null);
  const setSelectedItem = (next: FreshnessItem | null) => {
    setSelectedItemId(next?.id ?? null);
    // Clear pending on any selection change (manual close, click another row).
    setPendingApproveItemId(null);
  };
  // Win #32 watcher: close ONLY when the pending item's chip turns green.
  //
  // The chip flip is instantaneous because `useMarkPageUpdated.onMutate`
  // writes the optimistic green into the freshness cache the moment
  // the user clicks Approve (`useFreshness.ts:280-294`). The watcher
  // would otherwise fire in the same render cycle as the chip change
  // and the user perceives "panel closed first, chip changed second"
  // — opposite of what we want.
  //
  // Hold the panel open for ~700ms AFTER the green transition so the
  // user visibly registers the chip change before the panel unmounts.
  // If the chip flickers back to yellow/red mid-wait (e.g. a stale
  // server refetch lands before COMPUTE_FRESHNESS runs — see Win #27),
  // cleanup cancels the timer and the watcher re-arms when the chip
  // stabilizes back to green.
  //
  // Dep array uses primitive `id` + `status` (not the selectedItem
  // object) so plain freshness refetches with unchanged status don't
  // restart the timer.
  useEffect(() => {
    if (pendingApproveItemId === null) return;
    if (selectedItem === null) return;
    if (selectedItem.id !== pendingApproveItemId) return;
    if (selectedItem.status !== "green") return;
    const t = window.setTimeout(() => {
      setSelectedItemId(null);
      setPendingApproveItemId(null);
    }, 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingApproveItemId, selectedItem?.id, selectedItem?.status]);
  // Win #32 safety: if the chip never flips green within 30s (e.g. other
  // open proposals on the same doc keep it yellow/red), clear the pending
  // flag — do NOT close. Panel stays open; user closes manually if they
  // want. Avoids leaking a dangling "waiting" flag forever.
  useEffect(() => {
    if (pendingApproveItemId === null) return;
    const t = window.setTimeout(() => setPendingApproveItemId(null), 30_000);
    return () => window.clearTimeout(t);
  }, [pendingApproveItemId]);
  const { stored } = useReviewState();
  const refreshFreshness = useRefreshFreshness();
  const cancelRefresh = useCancelRefresh();
  // P2.1 — emit per-org "other" classification rate once per dataset.
  useImpactClassificationTelemetry(docData);
  // Optimistic state: stores the syncFinishedAt timestamp that was current when the user clicked.
  // Cleared as soon as the backend reports any new state (active stage or a newer syncFinishedAt).
  // Compares server timestamps only — clock-skew safe.
  const [optimistic, setOptimistic] = useState<{ clickedAt: number; baselineFinishedAt: string | null } | null>(null);
  const { data: confluenceStatus } = useConfluenceLastSync(true, optimistic !== null ? 1000 : 5000);
  // S1.2 — GitHub-side sync state. Polled symmetrically so the stepper +
  // dual-timestamp tooltip have a live feed. Optimistic click also
  // counts as "in-flight" — same UX guarantee as Confluence's branch.
  const { data: githubStatus } = useGitHubLastSync(true);
  // S3.4 — worker version chip. Refreshes every 30s; cheap GET that
  // reads one redis key. Used to detect deploy skew (worker on an
  // older build than the API) which caused the dogfooding
  // "click Refresh, nothing changes" failure mode.
  const { data: workerHealth } = useWorkerHealth();
  const githubActive = githubStatus?.activeJob != null;
  // S5 — `analyzing` is set by the API when the GitHub ingest has
  // finished (no active sync_job) but the post-ingest chain still has
  // work in flight (extractDependencies / buildArchitecture /
  // linkDocsToCode / computeFreshness / drafter). We expose a separate
  // "Analyzing changes…" pill for that window so the user sees the
  // dashboard isn't actually idle — proposals will appear shortly.
  const analyzing = githubStatus?.analyzing === true;
  const backendStage = confluenceStatus?.syncStage ?? "idle";
  const backendActive = backendStage === "ingesting" || backendStage === "linking" || backendStage === "computing";
  const isRefreshing = optimistic !== null || backendActive || githubActive;
  // Win #21 — removed the "Analyzing changes…" pill. Per-row drafter
  // spinners (Win #19) + auto-refetch on sync done (Win #22 below) cover
  // the UX gap. `analyzing` is still used at the Refresh-button-disable
  // check downstream to prevent double-triggering during in-flight sync.
  // Surface the "Refresh dropped" banner only when no refresh is currently
  // in flight — otherwise we'd flash stale state while a retry runs.
  const syncDroppedAt = !isRefreshing ? confluenceStatus?.syncDroppedAt ?? null : null;
  const syncDroppedReason = confluenceStatus?.syncDroppedReason ?? null;
  // P1 progress + cancel (2026-05-14): per-stage counts + cancel state.
  const syncPageTotal = confluenceStatus?.syncPageTotal ?? null;
  const syncPageProcessed = confluenceStatus?.syncPageProcessed ?? null;
  const cancelRequestedAt = confluenceStatus?.syncCancelRequestedAt ?? null;
  const isCancelling = isRefreshing && cancelRequestedAt != null;
  // Stage shown in chips: prefer real backend state; fall back to "ingesting" only during the brief optimistic window
  const syncStage = backendActive ? backendStage : optimistic !== null ? "ingesting" : backendStage;
  // Elapsed time uses CLIENT time since click — no server clock involvement, always sane
  const [elapsedMs, setElapsedMs] = useState(0);
  const { toast } = useToast();

  // S2.review-fix — deeplink from MyQueuePage's "Open" button. When
  // the URL carries `?matchId=...`, find the freshness row whose
  // match matches and open its DetailPanel. The param is consumed
  // once and stripped so refreshing the page doesn't keep re-opening
  // the drawer after the user closes it. Toast when the row isn't
  // loaded (filter, deleted, paged out) so the user isn't left
  // wondering where it went.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedMatchId = searchParams.get("matchId");
  useEffect(() => {
    if (!linkedMatchId || docData.length === 0) return;
    const hit = docData.find((d) => d.matchId === linkedMatchId);
    if (hit) {
      setSelectedItemId(hit.id);
    } else {
      toast({
        title: "Couldn't open that row",
        description:
          "The matching freshness row isn't loaded — it may be filtered out or no longer exists.",
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete("matchId");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedMatchId, docData.length]);

  // Hand off from optimistic to backend state as soon as backend confirms anything new
  useEffect(() => {
    if (optimistic === null) return;
    // Backend now reports an active stage → optimistic flag is no longer needed
    if (backendActive) {
      setOptimistic(null);
      return;
    }
    // Backend reports done with a NEW finishedAt (sync completed before we even saw an active stage)
    if (
      backendStage === "done" &&
      confluenceStatus?.syncFinishedAt &&
      confluenceStatus.syncFinishedAt !== optimistic.baselineFinishedAt
    ) {
      const t = window.setTimeout(() => setOptimistic(null), 600);
      return () => window.clearTimeout(t);
    }
  }, [backendStage, backendActive, confluenceStatus?.syncFinishedAt, optimistic]);

  // Poll generations on this page so a freshness row that was generated
  // elsewhere flips to "created" without a manual refresh. The
  // Undocumented page does its own polling for its own table; this poll
  // exists only for the freshness-table side-effect (invalidating
  // ["freshness"] when a generation transitions to created).
  const { data: generations } = useDocGenerations({
    refetchInterval: (query) => {
      const gens = query.state.data;
      const hasActive = gens?.some((g) => g.status === "pending" || g.status === "generating");
      return hasActive ? 3000 : false;
    },
  });

  const prevGenerationsRef = useRef<DocGeneration[]>([]);
  useEffect(() => {
    const prev = prevGenerationsRef.current;
    const current = generations ?? [];
    const justCreated = current.some(
      (g) => g.status === "created" &&
        prev.find((p) => p.id === g.id)?.status !== "created",
    );
    if (justCreated) {
      qc.invalidateQueries({ queryKey: ["freshness"] });
    }
    prevGenerationsRef.current = current;
  }, [generations, qc]);

  // Tick a 1s clock to update elapsed time while refreshing.
  // Prefer client-side click time to avoid clock skew on the displayed timer.
  const startedAt = optimistic?.clickedAt
    ?? (confluenceStatus?.syncStartedAt ? new Date(confluenceStatus.syncStartedAt).getTime() : null);
  useEffect(() => {
    if (!isRefreshing || !startedAt) {
      setElapsedMs(0);
      return;
    }
    setElapsedMs(Date.now() - startedAt);
    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRefreshing, startedAt]);

  // When the backend transitions out of an active stage, invalidate freshness data and toast errors
  const prevStageRef = useRef<string>(syncStage);
  // Win #22 — auto-invalidate freshness when GitHub-side sync transitions
  // from in-flight to idle. The existing stage-transition effect below
  // only covers the Confluence syncStage; a GitHub push (webhook OR manual
  // ingest) flips `analyzing` / `activeJob` without touching syncStage, so
  // without this effect the table sits stale until the user manually
  // refreshes. Edge-triggered via ref so we fire exactly once per cycle.
  const inFlight = analyzing || githubActive;
  const wasInFlightRef = useRef(inFlight);
  useEffect(() => {
    if (wasInFlightRef.current && !inFlight) {
      qc.invalidateQueries({ queryKey: ["freshness"] });
    }
    wasInFlightRef.current = inFlight;
  }, [inFlight, qc]);

  useEffect(() => {
    const prev = prevStageRef.current;
    if (prev !== syncStage) {
      // Any stage transition is worth invalidating freshness queries (linking adds refs, computing updates scores)
      qc.invalidateQueries({ queryKey: ["freshness"] });
      // On completion, surface error if any. Three branches in priority order:
      //   1. top-level failure → destructive toast
      //   2. otherwise-successful run with structured warnings → destructive
      //      toast that names the first failure + count of the rest. Without
      //      this, partial failures (one space's listPages 503'd) were silenced
      //      and the table appeared correct while missing data.
      //   3. clean success → existing happy-path toast
      if (syncStage === "done" && (prev === "ingesting" || prev === "linking" || prev === "computing")) {
        if (confluenceStatus?.syncError) {
          toast({
            title: "Refresh failed",
            description: confluenceStatus.syncError,
            variant: "destructive",
          });
        } else if (confluenceStatus?.syncErrorSummary?.length) {
          const warnings = confluenceStatus.syncErrorSummary;
          const first = warnings[0];
          const firstLabel =
            first.kind === "space_list_pages"
              ? `space ${first.spaceKey}`
              : `page in ${first.spaceKey}`;
          const rest = warnings.length - 1;
          toast({
            title: "Refresh completed with warnings",
            description:
              rest > 0
                ? `${warnings.length} items skipped: ${firstLabel} +${rest} more`
                : `Skipped ${firstLabel}: ${first.message}`,
            variant: "destructive",
          });
        } else {
          toast({ title: "Refresh complete", description: "Freshness scores updated." });
        }
      }
      prevStageRef.current = syncStage;
    }
  }, [syncStage, qc, toast, confluenceStatus?.syncError, confluenceStatus?.syncErrorSummary]);

  // Derivation order:
  //   1. Backend MatchStatus (source of truth for any item with a DocCodeMatch row)
  //   2. localStorage stored state (only for items without a match — pre-link triage)
  //   3. AI-generated drafts surface as needs_review
  //   4. Priority heuristic for everything else
  const reviewStateMap = useMemo(() => {
    const map: Record<string, ReviewState> = {};
    docData.forEach((item) => {
      map[item.id] = deriveReviewState(item, stored, item.id);
    });
    return map;
  }, [docData, stored]);

  const counts = useMemo(() => ({
    green: docData.filter((d) => d.status === "green").length,
    yellow: docData.filter((d) => d.status === "yellow").length,
    red: docData.filter((d) => d.status === "red").length,
    draft: docData.filter((d) => d.status === "draft").length,
  }), [docData]);

  // Single source of truth: backend /api/v1/matches/queue/summary aggregates the
  // canonical "action required" buckets (needs_review + unmapped). The Review
  // Queue tab counts read from the same endpoint, so this badge cannot drift
  // apart from the queue. While loading, fall back to a conservative client-side
  // derivation so the badge isn't blank on first paint.
  const fallbackNeedsReview = useMemo(
    () => Object.values(reviewStateMap).filter((s) => s === "needs_review").length,
    [reviewStateMap],
  );
  const needsReviewCount = queueSummary?.tabs?.open ?? fallbackNeedsReview;

  // The undocumented count drives the SummaryBar deeplink pill. The
  // Undocumented page owns the matching "hide services whose generation
  // finished" filtering for its own table; this page only needs the
  // raw count to render the pill.
  const undocumentedCount = (undocumentedServices ?? []).length;
  // Sprint item 2 — count of newly-arrived Confluence spaces with no trusted
  // matches yet (`flavor: "structural"`). Drives a separate pill so a user
  // who just clicked Refresh and added a space in Confluence sees a clear
  // signal — without this pill, the new space silently doesn't appear in the
  // main freshness table (trust gate hides pages with no DocCodeMatch).
  const newSpaceCount = (undocumentedServices ?? []).filter(
    (s) => s.kind === "space" && s.flavor === "structural",
  ).length;
  const totalSpaces = useMemo(() => new Set(docData.map((d) => d.space)).size, [docData]);

  const filtered = useMemo(() => {
    if (!statusFilter) return docData;
    return docData.filter((d) => d.status === statusFilter);
  }, [docData, statusFilter]);

  const handleGenerateFromTable = (item: FreshnessItem) => {
    if (!item.serviceNodeId) return;
    setGenerateTarget({ serviceNodeId: item.serviceNodeId, repoName: item.pageTitle });
  };

  // SummaryBar pills toggle the freshness status filter — the undocumented
  // pill is now a Link to /dashboard/coverage-gaps (handled inside SummaryBar).
  const handleSummaryFilter = (status: string | null) => {
    setStatusFilter((prev) => (prev === status ? null : status));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-foreground tracking-tight">Freshness</h1>
        <div className="flex items-center gap-2">
          {isRefreshing && (
            <div className="flex items-center gap-1.5 text-2xs text-muted-foreground" data-testid="refresh-stepper">
              {/* S1.2 — GitHub stage runs in parallel with Confluence;
                  shown first to reflect the typical "pull-then-link"
                  mental model. `done` flips to true once the ingest
                  finishes (no activeJob), but the chip only renders
                  when isRefreshing is true overall, so it'll fall
                  off the row once Confluence also lands. */}
              <StageChip
                label={
                  githubStatus?.activeJob != null
                    ? `GitHub ${githubStatus.activeJob.progress}%`
                    : "GitHub"
                }
                active={githubActive}
                done={!githubActive}
              />
              <span className="text-muted-foreground/40">→</span>
              <StageChip
                label={
                  syncStage === "ingesting" && syncPageTotal != null
                    ? `Confluence ${syncPageProcessed ?? 0}/${syncPageTotal}`
                    : "Confluence"
                }
                active={syncStage === "ingesting"}
                done={syncStage === "linking" || syncStage === "computing"}
              />
              <span className="text-muted-foreground/40">→</span>
              <StageChip label="Linking" active={syncStage === "linking"} done={syncStage === "computing"} />
              <span className="text-muted-foreground/40">→</span>
              <StageChip label="Scoring" active={syncStage === "computing"} done={false} />
              {isRefreshing && !isCancelling && (
                <button
                  type="button"
                  data-testid="refresh-cancel"
                  onClick={() => cancelRefresh.mutate()}
                  disabled={cancelRefresh.isPending}
                  className="ml-2 inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-2xs text-muted-foreground hover:border-destructive/40 hover:text-destructive hover:bg-destructive/5 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
              {isCancelling && (
                <span className="ml-2 text-2xs text-muted-foreground italic" data-testid="refresh-cancelling">
                  Cancelling…
                </span>
              )}
            </div>
          )}
          {/* Win #21 — removed the "Analyzing changes…" pill block.
              Per-row drafter spinners (Win #19) + freshness auto-refetch
              on sync done (Win #22) replace the global indicator. */}
          {/* Sync-service status surface — user-facing, plain English.
              Default state (everything healthy) renders nothing —
              absence of error is the signal, and the Refresh button
              + stepper already convey "system is processing".
              We only break that silence when the user's refreshes
              are at risk:
                - sync service unreachable → red "Updates paused"
                - api/worker on different builds (mid-deploy or
                  forgotten restart) → amber "Updates may be delayed"
              Backend identifiers (gitSha, pid, heartbeat age, queue
              depth) stay OUT of the UI — operators have curl +
              .logs for those. */}
          {workerHealth?.api && (() => {
            const w = workerHealth.worker;
            if (!w) {
              return (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      data-testid="worker-offline-pill"
                      className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-2xs font-medium text-destructive"
                    >
                      <AlertCircle className="h-3 w-3" />
                      Updates paused
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs">
                    The background sync service is unavailable, so documentation refreshes won't run right now. Try again in a moment; contact your administrator if it persists.
                  </TooltipContent>
                </Tooltip>
              );
            }
            // Multi-worker orphan state — ≥2 worker processes alive AND
            // they're running different gitShas (round-robin shares
            // jobs across them, so ~50% of work runs stale code). The
            // boot guard refuses NEW joiners with this mismatch, but
            // PRE-guard orphans need explicit operator cleanup. This
            // pill is the discoverability surface — without it the
            // user would only notice when telemetry looks weird.
            if (workerHealth.multiWorker && workerHealth.workerShaSkew) {
              const pids = (workerHealth.workers ?? []).map((x) => x.pid);
              return (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      data-testid="multi-worker-pill"
                      className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-2xs font-medium text-destructive"
                    >
                      <AlertCircle className="h-3 w-3" />
                      Multiple workers detected
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs">
                    Two or more sync processes are running on different builds. Some refreshes may use stale code. Run <code className="font-mono text-xs">pnpm dev:restart</code> to clean up. (pids: {pids.join(", ")})
                  </TooltipContent>
                </Tooltip>
              );
            }
            if (w.gitSha !== workerHealth.api.gitSha) {
              // Deploy-skew escalation: a skew that has lingered past
              // SKEW_ESCALATE_AFTER_MS is operationally different from
              // a transient rolling-deploy window. The worker's
              // auto-restart watchdog (if enabled) would have already
              // fired and recovered within 5 min; persistence past 10
              // min implies the watchdog is off OR loop-restarting on
              // a bad image. Escalate the pill from 🟡 to 🔴 so the
              // user understands this isn't transient.
              const SKEW_ESCALATE_AFTER_MS = 10 * 60_000;
              const skewSince = workerHealth.skewSince;
              const escalated =
                typeof skewSince === "string" &&
                Date.now() - new Date(skewSince).getTime() > SKEW_ESCALATE_AFTER_MS;
              if (escalated) {
                return (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        data-testid="worker-version-chip"
                        data-skew="true"
                        data-escalated="true"
                        className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-2xs font-medium text-destructive"
                      >
                        <AlertCircle className="h-3 w-3" />
                        Updates falling behind
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-xs">
                      Sync service hasn't caught up to the latest deploy. Try refreshing the page; contact your administrator if it persists.
                    </TooltipContent>
                  </Tooltip>
                );
              }
              return (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      data-testid="worker-version-chip"
                      data-skew="true"
                      className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 text-2xs font-medium text-warning"
                    >
                      <AlertCircle className="h-3 w-3" />
                      Updates may be delayed
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs">
                    The system is mid-deployment. Documentation refreshes may take a little longer than usual until everything settles.
                  </TooltipContent>
                </Tooltip>
              );
            }
            return null;
          })()}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => {
                  setOptimistic({
                    clickedAt: Date.now(),
                    baselineFinishedAt: confluenceStatus?.syncFinishedAt ?? null,
                  });
                  refreshFreshness.mutate(undefined, {
                    onSuccess: (data: unknown) => {
                      const r = data as { status?: string; startedAt?: string } | undefined;
                      if (r?.status === "already_running") {
                        toast({ title: "Already refreshing", description: "A sync is already in progress." });
                      } else {
                        toast({ title: "Refreshing…", description: "Syncing Confluence + GitHub. Scores will update automatically." });
                      }
                      qc.invalidateQueries({ queryKey: ["confluence", "status"] });
                      // S1.1 — refresh route now also enqueues GitHub
                      // ingest. Invalidate the symmetric query so the
                      // GitHub stepper picks up the activeJob the
                      // worker is about to write.
                      qc.invalidateQueries({ queryKey: ["github", "last-sync"] });
                    },
                    onError: (err: unknown) => {
                      setOptimistic(null);
                      const message = (err as { message?: string })?.message;
                      toast({ title: "Refresh failed", description: message ?? "Unknown error", variant: "destructive" });
                    },
                  });
                }}
                disabled={isRefreshing || refreshFreshness.isPending || analyzing}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing || refreshFreshness.isPending ? "animate-spin" : ""}`} />
                {isRefreshing ? `Refreshing… ${formatElapsed(elapsedMs)}` : "Refresh"}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <div className="space-y-1">
                <div>
                  Re-pulls Confluence pages + GitHub commits, re-links docs to code, and recomputes freshness scores.
                </div>
                {/* S1.2 — dual-timestamp surface. Honest about what's
                    been seen on each side; "n/a" when never synced. */}
                <div className="text-2xs text-muted-foreground" data-testid="refresh-last-synced">
                  Last sync: Confluence {formatLastSyncedShort(confluenceStatus?.lastSyncedAt ?? null)} · GitHub {formatLastSyncedShort(githubStatus?.lastSyncedAt ?? null)}
                </div>
              </div>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {syncDroppedAt && (
        <Alert variant="destructive" data-testid="refresh-dropped-banner">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Last refresh dropped</AlertTitle>
          <AlertDescription>
            {syncDroppedReason ?? "Lock held by another job."}{" "}
            <button
              type="button"
              onClick={() => {
                setOptimistic({
                  clickedAt: Date.now(),
                  baselineFinishedAt: confluenceStatus?.syncFinishedAt ?? null,
                });
                refreshFreshness.mutate(undefined, {
                  onSuccess: () => qc.invalidateQueries({ queryKey: ["confluence", "status"] }),
                  onError: () => setOptimistic(null),
                });
              }}
              className="underline hover:no-underline"
            >
              Retry
            </button>
          </AlertDescription>
        </Alert>
      )}

      <SummaryBar
        counts={counts}
        activeFilter={statusFilter}
        onFilter={handleSummaryFilter}
        totalPages={docData.length}
        totalSpaces={totalSpaces}
        needsReviewCount={needsReviewCount}
        undocumentedCount={undocumentedCount}
        newSpaceCount={newSpaceCount}
      />

      <FreshnessTable
        data={filtered}
        serverTotal={serverTotal}
        onRowClick={setSelectedItem}
        onGenerate={handleGenerateFromTable}
      />

      {selectedItem && (
        <DetailPanel
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onApproveStarted={() => setPendingApproveItemId(selectedItem.id)}
          onGenerate={handleGenerateFromTable}
        />
      )}

      {generateTarget && (
        <GenerateDocModal
          serviceNodeId={generateTarget.serviceNodeId}
          repoName={generateTarget.repoName}
          onClose={() => setGenerateTarget(null)}
        />
      )}

    </div>
  );
}
