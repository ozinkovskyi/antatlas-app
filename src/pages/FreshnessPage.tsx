import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronDown, Loader2, AlertCircle, RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import SummaryBar from "@/components/dashboard/SummaryBar";
import FreshnessTable from "@/components/dashboard/FreshnessTable";
import UndocumentedTable from "@/components/dashboard/UndocumentedTable";
import DetailPanel from "@/components/dashboard/DetailPanel";
import type { FreshnessItem } from "@/data/types";
import { useReviewState, deriveReviewState, type ReviewState } from "@/lib/reviewState";
import { useFreshnessPages, useFreshnessSummary, useUndocumentedServices, useRefreshFreshness, useConfluenceLastSync } from "@/hooks/useFreshness";
import type { UndocumentedService, RefreshFreshnessResponse } from "@/hooks/useFreshness";
import { useApproveMatch, useRejectMatch, useDeferMatch, useQueueSummary } from "@/hooks/useMatchEvidence";
import { useConfluenceSpaces, useGenerateDocs, useDocGenerations, type DocGeneration } from "@/hooks/useDocs";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Tab = "freshness" | "undocumented";

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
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

// ── Generate modal ──────────────────────────────────────────────────

function GenerateDocModal({
  serviceNodeId,
  repoName,
  onClose,
}: {
  serviceNodeId: string;
  repoName: string;
  onClose: () => void;
}) {
  const { data: spaces, isLoading: loadingSpaces } = useConfluenceSpaces();
  const generateDocs = useGenerateDocs();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [spaceId, setSpaceId] = useState("");
  const effectiveSpaceId = spaceId || spaces?.[0]?.id || "";

  const handleSubmit = async () => {
    if (!effectiveSpaceId) return;
    try {
      await generateDocs.mutateAsync({ spaceId: effectiveSpaceId, serviceNodeIds: [serviceNodeId] });
      qc.invalidateQueries({ queryKey: ["docs"] });
      qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
      qc.invalidateQueries({ queryKey: ["freshness", "pages"] });
      toast({ title: "Generation started", description: `Draft page for ${repoName} will appear in Confluence shortly.` });
      onClose();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const message = (err as { message?: string })?.message;
      if (status === 409) {
        toast({ title: "Generation already in progress", description: "Wait for the current generation to finish.", variant: "destructive" });
      } else if (status === 400 && message?.includes("write")) {
        toast({ title: "Confluence write access required", description: "Reconnect Confluence in Settings.", variant: "destructive" });
      } else {
        toast({ title: "Failed to start generation", description: message ?? "Unknown error", variant: "destructive" });
      }
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm rounded-xl border border-border bg-card shadow-xl">
        <div className="border-b border-border px-5 py-4">
          <h2 className="text-sm font-semibold text-foreground">Generate documentation</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Create a Confluence draft for <span className="font-medium text-foreground">{repoName}</span>
          </p>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">Target space</label>
            {loadingSpaces ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </div>
            ) : !spaces || spaces.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                No Confluence spaces found. Sync Confluence first.
              </div>
            ) : (
              <div className="relative">
                <select
                  value={effectiveSpaceId}
                  onChange={(e) => setSpaceId(e.target.value)}
                  className="w-full appearance-none rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-accent pr-8"
                >
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.key})</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              </div>
            )}
          </div>
          <div className="rounded-md border border-border bg-surface-subtle px-3 py-2">
            <p className="text-2xs text-muted-foreground leading-relaxed">
              Generates 11 sections (overview, architecture, tech stack, getting started, etc.) using AI analysis of the source code.
              Takes <strong className="text-foreground">~2 min</strong> per service. Page will be created as a <strong className="text-foreground">draft</strong>.
            </p>
          </div>
        </div>
        <div className="border-t border-border px-5 py-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={generateDocs.isPending}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={generateDocs.isPending || !effectiveSpaceId || loadingSpaces || !spaces?.length}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {generateDocs.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookOpen className="h-3.5 w-3.5" />}
            {generateDocs.isPending ? "Starting…" : "Generate"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────

export default function FreshnessPage() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<Tab>("freshness");
  const [selectedItem, setSelectedItem] = useState<FreshnessItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [generateTarget, setGenerateTarget] = useState<{ serviceNodeId: string; repoName: string } | null>(null);
  const [undoToast, setUndoToast] = useState<{ message: string; undo: () => void } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const {
    items: apiItems,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useFreshnessPages();
  const { data: summary } = useFreshnessSummary();
  const { data: queueSummary } = useQueueSummary();
  const { data: undocumentedServices } = useUndocumentedServices();
  const docData: FreshnessItem[] = useMemo(() => apiItems, [apiItems]);
  const { stored, setItemState } = useReviewState();
  const approveMatch = useApproveMatch();
  const rejectMatch = useRejectMatch();
  const deferMatch = useDeferMatch();
  const generateDocs = useGenerateDocs();
  const refreshFreshness = useRefreshFreshness();
  // Optimistic state: stores the syncFinishedAt timestamp that was current when the user clicked.
  // Cleared as soon as the backend reports any new state (active stage or a newer syncFinishedAt).
  // Compares server timestamps only — clock-skew safe.
  const [optimistic, setOptimistic] = useState<{ clickedAt: number; baselineFinishedAt: string | null } | null>(null);
  const { data: confluenceStatus } = useConfluenceLastSync(true, optimistic !== null ? 1000 : 5000);
  const backendStage = confluenceStatus?.syncStage ?? "idle";
  const backendActive = backendStage === "ingesting" || backendStage === "linking" || backendStage === "computing";
  const isRefreshing = optimistic !== null || backendActive;
  // Stage shown in chips: prefer real backend state; fall back to "ingesting" only during the brief optimistic window
  const syncStage = backendActive ? backendStage : optimistic !== null ? "ingesting" : backendStage;
  // Elapsed time uses CLIENT time since click — no server clock involvement, always sane
  const [elapsedMs, setElapsedMs] = useState(0);
  const { toast } = useToast();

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

  // Poll generations whenever any are active (pending/generating), regardless of tab
  const { data: generations } = useDocGenerations({
    refetchInterval: (query) => {
      const gens = query.state.data;
      const hasActive = gens?.some((g) => g.status === "pending" || g.status === "generating");
      return hasActive ? 3000 : activeTab === "undocumented" ? 5000 : false;
    },
  });
  const generationList = generations ?? [];

  // Invalidate freshness data when a generation transitions to "created"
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
  useEffect(() => {
    const prev = prevStageRef.current;
    if (prev !== syncStage) {
      // Any stage transition is worth invalidating freshness queries (linking adds refs, computing updates scores)
      qc.invalidateQueries({ queryKey: ["freshness"] });
      // On completion, surface error if any
      if (syncStage === "done" && (prev === "ingesting" || prev === "linking" || prev === "computing")) {
        if (confluenceStatus?.syncError) {
          toast({
            title: "Refresh failed",
            description: confluenceStatus.syncError,
            variant: "destructive",
          });
        } else {
          toast({ title: "Refresh complete", description: "Freshness scores updated." });
        }
      }
      prevStageRef.current = syncStage;
    }
  }, [syncStage, qc, toast, confluenceStatus?.syncError]);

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

  // Hide services whose generation already finished (created/skipped) — they live in Review now
  const visibleUndocumentedServices = useMemo(() => {
    const services = undocumentedServices ?? [];
    if (services.length === 0) return services;
    const completed = generationList.filter((g) => g.status === "created" || g.status === "skipped");
    const completedServiceNodeIds = new Set(
      completed.map((g) => g.serviceNodeId).filter((id): id is string => id !== null),
    );
    const completedTitles = completed.map((g) => g.title);
    return services.filter((s) => {
      if (s.serviceNodeId && completedServiceNodeIds.has(s.serviceNodeId)) return false;
      if (completedTitles.some((t) => t === s.name || t.startsWith(s.name + " "))) return false;
      return true;
    });
  }, [undocumentedServices, generationList]);
  const undocumentedCount = visibleUndocumentedServices.length;
  const totalSpaces = useMemo(() => new Set(docData.map((d) => d.space)).size, [docData]);

  const filtered = useMemo(() => {
    if (!statusFilter) return docData;
    return docData.filter((d) => d.status === statusFilter);
  }, [docData, statusFilter]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const setItemStateWithUndo = (id: string, next: ReviewState) => {
    const prev = reviewStateMap[id] ?? "needs_review";
    if (prev === next) return;
    const item = docData.find((d) => d.id === id);
    const matchId = item?.matchId ?? null;

    // Backend-backed path: items with a DocCodeMatch row dispatch mutations.
    // Undo replays the inverse mutation (or a defer when restoring to needs_review).
    if (matchId) {
      const dispatch = (state: ReviewState) => {
        if (state === "reviewed") approveMatch.mutate({ matchId });
        else if (state === "dismissed") rejectMatch.mutate({ matchId });
        else deferMatch.mutate({ matchId });
      };
      dispatch(next);
      if (undoTimerRef.current !== null) { window.clearTimeout(undoTimerRef.current); undoTimerRef.current = null; }
      setUndoToast({
        message: next === "reviewed" ? "Marked reviewed" : next === "dismissed" ? "Dismissed" : "Restored to needs review",
        undo: () => dispatch(prev),
      });
      undoTimerRef.current = window.setTimeout(() => { setUndoToast(null); undoTimerRef.current = null; }, 5000);
    } else {
      // No match yet: keep localStorage triage path.
      setItemState(id, next);
      if (undoTimerRef.current !== null) { window.clearTimeout(undoTimerRef.current); undoTimerRef.current = null; }
      setUndoToast({
        message: next === "reviewed" ? "Marked reviewed" : next === "dismissed" ? "Dismissed" : "Restored to needs review",
        undo: () => setItemState(id, prev),
      });
      undoTimerRef.current = window.setTimeout(() => { setUndoToast(null); undoTimerRef.current = null; }, 5000);
    }

    // If marking a draft as reviewed, the user likely just published it in Confluence.
    // Trigger a Confluence re-sync so ConfluencePage.status flips from "draft" → "current".
    if (next === "reviewed") {
      if (item?.status === "draft" && !refreshFreshness.isPending) {
        setOptimistic({
          clickedAt: Date.now(),
          baselineFinishedAt: confluenceStatus?.syncFinishedAt ?? null,
        });
        refreshFreshness.mutate(undefined, {
          onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["confluence", "status"] });
          },
        });
      }
    }
  };

  const handleGenerateFromTable = (item: FreshnessItem) => {
    if (!item.serviceNodeId) return;
    setGenerateTarget({ serviceNodeId: item.serviceNodeId, repoName: item.pageTitle });
  };

  const handleGenerateFromUndocumented = (service: UndocumentedService) => {
    if (!service.serviceNodeId) return;
    setGenerateTarget({ serviceNodeId: service.serviceNodeId, repoName: service.name });
  };

  const handleRetryGeneration = (service: UndocumentedService, gen: DocGeneration) => {
    if (!service.serviceNodeId || !gen.spaceId) {
      handleGenerateFromUndocumented(service);
      return;
    }
    generateDocs.mutate(
      { spaceId: gen.spaceId, serviceNodeIds: [service.serviceNodeId] },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["docs"] });
          qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
          toast({ title: "Retry started", description: `Re-generating doc for ${service.name}.` });
        },
        onError: (err: unknown) => {
          const status = (err as { status?: number })?.status;
          const message = (err as { message?: string })?.message;
          if (status === 409) {
            toast({ title: "Generation already in progress", description: "Wait for the current generation to finish.", variant: "destructive" });
          } else {
            toast({ title: "Retry failed", description: message ?? "Unknown error", variant: "destructive" });
          }
        },
      },
    );
  };

  // Switch to undocumented tab when clicking "N undocumented" in SummaryBar
  const handleSummaryFilter = (status: string | null) => {
    if (status === "no_doc") {
      if (activeTab === "undocumented") {
        setActiveTab("freshness");
        setStatusFilter(null);
      } else {
        setActiveTab("undocumented");
        setStatusFilter(null);
      }
    } else {
      setActiveTab("freshness");
      setStatusFilter(activeTab === "freshness" && statusFilter === status ? null : status);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-foreground tracking-tight">Freshness</h1>
        <div className="flex items-center gap-2">
          {isRefreshing && (
            <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <StageChip label="Confluence" active={syncStage === "ingesting"} done={syncStage === "linking" || syncStage === "computing"} />
              <span className="text-muted-foreground/40">→</span>
              <StageChip label="Linking" active={syncStage === "linking"} done={syncStage === "computing"} />
              <span className="text-muted-foreground/40">→</span>
              <StageChip label="Scoring" active={syncStage === "computing"} done={false} />
            </div>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => {
                  setOptimistic({
                    clickedAt: Date.now(),
                    baselineFinishedAt: confluenceStatus?.syncFinishedAt ?? null,
                  });
                  refreshFreshness.mutate(undefined, {
                    onSuccess: (data: RefreshFreshnessResponse) => {
                      if (data.status === "already_running") {
                        // Drop the optimistic flag — there is no NEW run to wait on; the
                        // existing in-flight run is what the polling will already reflect.
                        setOptimistic(null);
                        const startedMs = data.startedAt ? Date.now() - new Date(data.startedAt).getTime() : null;
                        const elapsed = startedMs && startedMs > 0 ? ` (started ${formatElapsed(startedMs)} ago)` : "";
                        toast({
                          title: "Refresh already in progress",
                          description: `A sync is already running${elapsed}.`,
                        });
                      } else {
                        toast({ title: "Refreshing…", description: "Syncing Confluence. Scores will update automatically." });
                      }
                      qc.invalidateQueries({ queryKey: ["confluence", "status"] });
                    },
                    onError: (err: unknown) => {
                      setOptimistic(null);
                      const message = (err as { message?: string })?.message;
                      toast({ title: "Refresh failed", description: message ?? "Unknown error", variant: "destructive" });
                    },
                  });
                }}
                disabled={isRefreshing || refreshFreshness.isPending}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing || refreshFreshness.isPending ? "animate-spin" : ""}`} />
                {isRefreshing ? `Refreshing… ${formatElapsed(elapsedMs)}` : "Refresh"}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-xs text-xs">
              Re-pulls all Confluence pages, re-links them to code, and recomputes freshness scores.
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <SummaryBar
        counts={counts}
        activeFilter={activeTab === "undocumented" ? "no_doc" : statusFilter}
        onFilter={handleSummaryFilter}
        totalPages={docData.length}
        totalSpaces={totalSpaces}
        needsReviewCount={needsReviewCount}
        undocumentedCount={undocumentedCount}
      />

      {/* Tabs */}
      <div className="flex items-center gap-0.5 border-b border-border">
        <button
          onClick={() => { setActiveTab("freshness"); setStatusFilter(null); }}
          className={`relative px-3 pb-2 pt-1 text-xs font-medium transition-colors ${
            activeTab === "freshness"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Doc Freshness
          <span className="ml-1.5 text-2xs tabular-nums text-muted-foreground">{docData.length}</span>
          {activeTab === "freshness" && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>
        <button
          onClick={() => setActiveTab("undocumented")}
          className={`relative px-3 pb-2 pt-1 text-xs font-medium transition-colors ${
            activeTab === "undocumented"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Undocumented
          {undocumentedCount > 0 && (
            <span className={`ml-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums ${
              activeTab === "undocumented"
                ? "bg-accent text-accent-foreground"
                : "bg-muted text-muted-foreground"
            }`}>
              {undocumentedCount}
            </span>
          )}
          {activeTab === "undocumented" && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
          )}
        </button>
      </div>

      {/* Tab content */}
      {activeTab === "freshness" ? (
        <FreshnessTable
          data={filtered}
          onRowClick={setSelectedItem}
          reviewState={reviewStateMap}
          onReviewStateChange={setItemStateWithUndo}
          onGenerate={handleGenerateFromTable}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
        />
      ) : (
        <UndocumentedTable
          services={visibleUndocumentedServices}
          generations={generationList}
          onGenerate={handleGenerateFromUndocumented}
          onRetry={handleRetryGeneration}
        />
      )}

      {selectedItem && (
        <DetailPanel
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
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

      {undoToast && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
          <span className="text-xs text-foreground">{undoToast.message}</span>
          <button
            onClick={() => {
              undoToast.undo();
              setUndoToast(null);
              if (undoTimerRef.current !== null) { window.clearTimeout(undoTimerRef.current); undoTimerRef.current = null; }
            }}
            className="text-2xs font-medium text-accent hover:underline"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
