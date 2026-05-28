import { Check, RefreshCw, Users, Github, X, Trash2, ExternalLink, Loader2, Search, ChevronDown, Webhook, Copy } from "lucide-react";
import CosmicBackground from "@/components/auth/CosmicBackground";
import { useDensity, type Density } from "@/hooks/useDensity";
import { useSettings } from "@/hooks/useSettings";
import { useMe } from "@/hooks/useMe";
import { useRepos, useDeleteRepo } from "@/hooks/useRepos";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { useApi } from "@/hooks/useApi";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { CircularProgress } from "@/components/ui/circular-progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { FreshnessTuningPanel } from "@/components/settings/FreshnessTuningPanel";
import { RetentionPanel } from "@/components/settings/RetentionPanel";
import { DrafterBudgetPanel } from "@/components/settings/DrafterBudgetPanel";
import { UsagePanel } from "@/components/settings/UsagePanel";
import { UsageHistoryPanel } from "@/components/settings/UsageHistoryPanel";
import { ConfluenceAiDraftsSection } from "@/components/settings/ConfluenceAiDraftsSection";
import { useTeamMembers, useUpdateMemberRole } from "@/hooks/useTeamMembers";
import { useAuditEvents } from "@/hooks/useAuditLog";

const densityOptions: { value: Density; label: string; description: string; lineCount: number; gap: string }[] = [
  { value: "compact",     label: "Compact",     description: "More rows visible",   lineCount: 5, gap: "gap-[3px]" },
  { value: "default",     label: "Default",     description: "Balanced",            lineCount: 4, gap: "gap-[5px]" },
  { value: "comfortable", label: "Comfortable", description: "More breathing room", lineCount: 3, gap: "gap-[7px]" },
];

export default function SettingsPage() {
  const { density, setDensity } = useDensity();
  const { data: settings } = useSettings();
  // S2.5 — Owner-only UI gating for forms that PUT settings. Backend
  // already enforces via requireRole("Owner") on the matching endpoints;
  // hiding the forms is the UX polish so Approvers don't see Save
  // buttons that 403 on click.
  const { data: meData } = useMe();
  const isOwner = meData?.membership?.role === "Owner";
  const deleteRepo = useDeleteRepo();
  const api = useApi();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [syncingRepos, setSyncingRepos] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showSyncHint, setShowSyncHint] = useState(false);
  const [repoSearch, setRepoSearch] = useState("");
  const [reposExpanded, setReposExpanded] = useState(false);
  // Advanced settings (Freshness tuning + Data retention) are
  // collapsed by default — they're org-policy knobs most users never
  // need to touch. Hiding them keeps the day-one Settings page lean.
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  // Collapsed by default — same affordance as Advanced settings, but
  // visible to every role (usage data is observational, not a knob).
  const [aiUsageExpanded, setAiUsageExpanded] = useState(false);
  const REPO_COLLAPSE_THRESHOLD = 8;

  const { data: syncJobs, hasActiveOrgSync, getRepoSync } = useSyncStatus();
  const lastSyncedAt = syncJobs?.find((j) => j.status === "done" && j.scope === "org")?.completedAt ?? null;
  const activeOrgSync = syncJobs?.find((j) => j.scope === "org" && j.status === "active") ?? null;
  const { data: repos } = useRepos({ refetchInterval: hasActiveOrgSync ? 3000 : false });

  const [searchParams, setSearchParams] = useSearchParams();

  // Toast on GitHub/Confluence reconnect redirect
  useEffect(() => {
    if (searchParams.get("github_reconnected") === "true") {
      toast({ title: "GitHub reconnected", description: "Installation updated successfully." });
      setSearchParams((p) => { p.delete("github_reconnected"); return p; }, { replace: true });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    }
    if (searchParams.get("confluence_reconnected") === "true") {
      toast({ title: "Confluence reconnected", description: "Spaces will sync shortly." });
      setSearchParams((p) => { p.delete("confluence_reconnected"); return p; }, { replace: true });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track previously notified job IDs to avoid duplicate toasts
  const notifiedJobs = useRef(new Set<string>());
  const syncJobsInitialized = useRef(false);

  // Toast on job completion/failure
  useEffect(() => {
    if (!syncJobs) return;

    // Pre-seed on first load so we don't toast for already-completed jobs
    if (!syncJobsInitialized.current) {
      syncJobsInitialized.current = true;
      for (const job of syncJobs) {
        if (job.status === "done" || job.status === "failed") {
          notifiedJobs.current.add(job.id);
        }
      }
      return;
    }

    for (const job of syncJobs) {
      if (job.status === "done" && !notifiedJobs.current.has(job.id)) {
        notifiedJobs.current.add(job.id);
        toast({ title: "Sync complete", description: job.scope === "org" ? "All repos synced" : "Repo synced" });
        queryClient.invalidateQueries({ queryKey: ["repos"] });

        // The ingestRepos worker job dispatches the post-ingest chain
        // (extractDependencies → buildArchitecture → linkDocsToCode →
        // computeFreshness) BEFORE flipping the syncJob to "done", but
        // that dispatch is fire-and-forget — the chain itself runs async
        // and typically takes another 15-45s. Without invalidating the
        // freshness surfaces here, a newly-added repo wouldn't appear in
        // the dashboard's freshness/undocumented lists until the user
        // hard-refreshed the page.
        //
        // Two-phase invalidation:
        //   1. Now — picks up anything already produced (early-returning
        //      legs of the chain that hit synchronously).
        //   2. After ~30s — picks up the rest once linkDocsToCode +
        //      computeFreshness finish. The exact timing is approximate,
        //      but a single follow-up invalidation matches user-visible
        //      "the dashboard updates without me clicking" behavior.
        const refreshFreshnessSurfaces = () => {
          queryClient.invalidateQueries({ queryKey: ["freshness"] });
          queryClient.invalidateQueries({ queryKey: ["matches", "queue"] });
        };
        refreshFreshnessSurfaces();
        const delayedRefreshId = window.setTimeout(refreshFreshnessSurfaces, 30_000);
        // Best-effort cleanup if the page unmounts before the timer fires.
        // We don't track this aggressively — the worst case is a no-op
        // invalidate after navigation.
        notifiedJobs.current.add(`__timer_${delayedRefreshId}`);
      }
      if (job.status === "failed" && !notifiedJobs.current.has(job.id)) {
        notifiedJobs.current.add(job.id);
        toast({ title: "Sync failed", description: job.error ?? "An error occurred", variant: "destructive" });
      }
    }
  }, [syncJobs, toast, queryClient]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await api.post("/api/v1/sync", {});
      queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        toast({ title: "Sync already in progress" });
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleManageRepos = async () => {
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/github/manage-url");
      window.open(url, "_blank", "noopener,noreferrer");
      setShowSyncHint(true);
    } catch {
      return;
    }
  };

  const handleSyncRepos = async () => {
    setSyncingRepos(true);
    try {
      const res = await api.post<{ queued: boolean; newRepoCount: number }>(
        "/api/v1/github/sync-repos",
        {},
      );
      setShowSyncHint(false);
      // Backend now scopes the ingestion to just the newly-added repos. Two
      // outcomes the user cares about:
      //  • queued=true  → there were N new repos; show how many are syncing
      //  • queued=false → user only revoked access (or did nothing new) →
      //    no spinner, just a one-line acknowledgement
      if (res.queued) {
        toast({
          title:
            res.newRepoCount === 1
              ? "Syncing 1 new repo"
              : `Syncing ${res.newRepoCount} new repos`,
        });
        queryClient.invalidateQueries({ queryKey: ["sync-status"] });
      } else {
        toast({ title: "No new repos to sync" });
      }
      // Refresh the visible repo list either way — deleteMany above may
      // have removed rows even when no new ones were added.
      queryClient.invalidateQueries({ queryKey: ["repos"] });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        toast({ title: "Sync already in progress" });
      }
    } finally {
      setSyncingRepos(false);
    }
  };

  const handleSyncRepo = async (repoId: string) => {
    try {
      await api.post(`/api/v1/repos/${repoId}/sync`, {});
      queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        toast({ title: "Sync already in progress for this repo" });
      }
    }
  };

  const handleDeleteRepo = async (repoId: string) => {
    await deleteRepo.mutateAsync(repoId);
    setConfirmDeleteId(null);
  };

  // Get org-wide sync progress for the header indicator
  const activeOrgJob = syncJobs?.find((j) => j.scope === "org" && j.status === "active");

  return (
    <div className="relative min-h-full overflow-hidden">
      <CosmicBackground />
      <div className="relative z-10 max-w-2xl space-y-5">
      <div>
        <h1 className="text-lg font-bold text-foreground tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Manage integrations and sync</p>
      </div>

      {/* Appearance */}
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Appearance</h2>
        </div>
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm text-foreground">Interface density</div>
              <div className="text-xs text-muted-foreground mt-0.5">Controls text size and table row height</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {densityOptions.map((opt) => {
              const isActive = density === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDensity(opt.value)}
                  className={`group flex flex-col items-start gap-2.5 rounded-lg border px-3 py-3 text-left transition-all ${
                    isActive
                      ? "border-accent bg-accent/5 text-foreground"
                      : "border-border hover:border-muted-foreground/30 hover:bg-muted/40 text-muted-foreground"
                  }`}
                >
                  {/* Visual preview */}
                  <div className={`w-full flex flex-col ${opt.gap}`}>
                    {Array.from({ length: opt.lineCount }).map((_, i) => (
                      <div
                        key={i}
                        className={`w-full h-[3px] rounded-sm ${isActive ? "bg-accent/25" : "bg-muted-foreground/15"}`}
                      />
                    ))}
                  </div>
                  <div>
                    <div className={`text-xs font-medium ${isActive ? "text-foreground" : "text-muted-foreground"}`}>
                      {opt.label}
                    </div>
                    <div className="text-2xs text-muted-foreground/70 mt-0.5">{opt.description}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Integrations */}
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Connected integrations</h2>
        </div>
        <div className="divide-y divide-border">
          <GitHubIntegrationRow
            connected={!!settings?.github.connected}
            detail={settings?.github.connected ? settings.github.accountLogin ?? "Connected" : "Not connected"}
            href={settings?.github.connected
              ? settings.github.accountLogin
                ? `https://github.com/${settings.github.accountLogin}`
                : settings.github.installationId
                  ? `https://github.com/settings/installations/${settings.github.installationId}`
                  : undefined
              : undefined}
            attribution={settings?.github}
          />
          <ConfluenceIntegrationRow
            connected={!!settings?.confluence.connected}
            detail={settings?.confluence.connected ? settings.confluence.siteUrl ?? "Connected" : "Not connected"}
            href={settings?.confluence.connected && settings.confluence.siteUrl ? `${settings.confluence.siteUrl}/wiki` : undefined}
            attribution={settings?.confluence}
          />
        </div>
      </section>

      {/* Repositories */}
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Repositories</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {repos?.length ?? 0} repos tracked · changes take effect immediately
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeOrgJob && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <CircularProgress progress={activeOrgJob.progress} size={14} strokeWidth={2} className="text-accent" />
                Syncing {activeOrgJob.progress}%
              </span>
            )}
            {showSyncHint && (
              <button
                onClick={handleSyncRepos}
                disabled={syncingRepos || hasActiveOrgSync}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {syncingRepos ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                {syncingRepos ? "Syncing..." : "Done on GitHub? Sync now"}
              </button>
            )}
            {isOwner && (
              <button
                onClick={handleManageRepos}
                data-testid="manage-access-github"
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <ExternalLink className="h-3 w-3" />
                Manage access on GitHub
              </button>
            )}
          </div>
        </div>

        {repos && repos.length > REPO_COLLAPSE_THRESHOLD && (
          <div className="px-4 py-2 border-b border-border">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search repositories..."
                value={repoSearch}
                onChange={(e) => setRepoSearch(e.target.value)}
                className="w-full rounded-md border border-border bg-background pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
          </div>
        )}

        {!repos || repos.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            No repositories indexed yet.
          </div>
        ) : (() => {
          const filtered = repoSearch
            ? repos.filter((r) => r.fullName.toLowerCase().includes(repoSearch.toLowerCase()))
            : repos;
          const showCollapse = !repoSearch && repos.length > REPO_COLLAPSE_THRESHOLD;
          const visible = showCollapse && !reposExpanded ? filtered.slice(0, REPO_COLLAPSE_THRESHOLD) : filtered;

          return (
            <>
            <div className="divide-y divide-border">
            {visible.map((repo) => {
              const repoSync = getRepoSync(repo.id);
              const isSyncing = !!repoSync || hasActiveOrgSync;

              return (
                <div key={repo.id} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <a href={`https://github.com/${repo.fullName}`} target="_blank" rel="noopener noreferrer" className="hover:opacity-70 transition-opacity shrink-0">
                      <Github className="h-4 w-4 text-muted-foreground" />
                    </a>
                    <div className="min-w-0">
                      <a href={`https://github.com/${repo.fullName}`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-foreground truncate hover:underline">
                        {repo.fullName}
                      </a>
                      <div className="text-xs text-muted-foreground">
                        {repo.fileCount.toLocaleString()} files
                        {repo.language ? ` · ${repo.language}` : ""}
                        {repo.lastSyncedAt
                          ? ` · synced ${new Date(repo.lastSyncedAt).toLocaleString()}`
                          : " · never synced"}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-4">
                    {confirmDeleteId === repo.id ? (
                      <>
                        <span className="text-xs text-muted-foreground">Remove and delete all data?</span>
                        <button
                          onClick={() => handleDeleteRepo(repo.id)}
                          disabled={deleteRepo.isPending}
                          className="rounded-md bg-destructive px-2 py-1 text-xs font-medium text-destructive-foreground hover:opacity-90 disabled:opacity-50"
                        >
                          {deleteRepo.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Yes, remove"}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              onClick={() => handleSyncRepo(repo.id)}
                              disabled={isSyncing}
                              className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
                            >
                              {repoSync ? (
                                <CircularProgress progress={repoSync.progress} size={14} strokeWidth={2} className="text-accent" />
                              ) : (
                                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                              )}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            {isSyncing ? "Sync in progress" : "Re-sync this repo"}
                          </TooltipContent>
                        </Tooltip>
                        {isOwner && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                data-testid={`repo-delete-${repo.id}`}
                                onClick={() => setConfirmDeleteId(repo.id)}
                                className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              Remove repository
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {showCollapse && (
            <button
              onClick={() => setReposExpanded(!reposExpanded)}
              className="flex w-full items-center justify-center gap-1.5 py-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${reposExpanded ? "rotate-180" : ""}`} />
              {reposExpanded
                ? "Show less"
                : `Show ${repos.length - REPO_COLLAPSE_THRESHOLD} more`}
            </button>
          )}
          </>
        );
        })()}
      </section>

      {/* Sync */}
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Sync status</h2>
        </div>
        <div className="px-4 py-3 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm text-foreground">Last synced</div>
              <div className="text-xs text-muted-foreground">
                {lastSyncedAt
                  ? new Date(lastSyncedAt).toLocaleString()
                  : "Never"}
              </div>
            </div>
            <button
              onClick={handleSync}
              disabled={syncing || hasActiveOrgSync}
              className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing || hasActiveOrgSync ? "animate-spin" : ""}`} />
              {syncing || hasActiveOrgSync ? "Syncing..." : "Re-sync now"}
            </button>
          </div>
          {activeOrgSync && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Syncing repositories…</span>
                <span>{activeOrgSync.progress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
                  style={{ width: `${activeOrgSync.progress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* AI usage — flat disclosure (mirrors Advanced settings shell).
          Collapsed by default so the Settings view stays compact for
          the common case (sync status / members / activity). Owner-only
          because cost / quota data is a billing surface — same gating
          rationale as Advanced settings. Approvers/Viewers don't see
          the disclosure at all. */}
      {isOwner && (
        <div data-testid="settings-ai-usage-block">
          <button
            type="button"
            data-testid="settings-ai-usage-toggle"
            aria-expanded={aiUsageExpanded}
            aria-controls="settings-ai-usage-content"
            onClick={() => setAiUsageExpanded(!aiUsageExpanded)}
            className="w-full flex items-center justify-between px-1 py-2 text-left text-sm font-semibold text-foreground hover:opacity-80 transition-opacity"
          >
            <h2 className="text-sm font-semibold text-foreground">AI usage</h2>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground transition-transform duration-300 ease-in-out ${aiUsageExpanded ? "rotate-180" : ""}`}
            />
          </button>
          <div
            id="settings-ai-usage-content"
            data-testid="settings-ai-usage-content"
            data-expanded={aiUsageExpanded ? "true" : "false"}
            className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${aiUsageExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          >
            <div className="overflow-hidden">
              <div className="space-y-5 pt-3">
                <UsagePanel />
                <UsageHistoryPanel />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Advanced settings — flat disclosure (no outer card chrome).
          The two panels below are already full-card components, so
          wrapping them in another bordered card creates the
          card-in-card visual that competes with the page rhythm.
          Toggle is styled as a subtle divider row, not a section
          header — reads as a secondary affordance, lighter than
          peers like "Sync status" or "Appearance".
          Wrapped in a single <div> so the page's `space-y-5` treats
          toggle + collapsed-grid as ONE block — no phantom gap above
          the zero-height grid when collapsed.
          S2.5 — Owner-only. Each panel inside PUTs org-policy settings;
          backend 403s non-Owners. Approvers/Viewers don't see the
          disclosure at all. */}
      {isOwner && (
        <div data-testid="settings-advanced-block">
          <button
            type="button"
            data-testid="settings-advanced-toggle"
            aria-expanded={advancedExpanded}
            aria-controls="settings-advanced-content"
            onClick={() => setAdvancedExpanded(!advancedExpanded)}
            className="w-full flex items-center justify-between px-1 py-2 text-left text-sm font-semibold text-foreground hover:opacity-80 transition-opacity"
          >
            <h2 className="text-sm font-semibold text-foreground">Advanced settings</h2>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground transition-transform duration-300 ease-in-out ${advancedExpanded ? "rotate-180" : ""}`}
            />
          </button>
          <div
            id="settings-advanced-content"
            data-testid="settings-advanced-content"
            data-expanded={advancedExpanded ? "true" : "false"}
            className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${advancedExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          >
            <div className="overflow-hidden">
              <div className="space-y-5 pt-3">
                <FreshnessTuningPanel />
                <DrafterBudgetPanel />
                <RetentionPanel />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* A8 — Organization members (Tier A). Lists every membership row
          for the resolved org. Raw clerkUserIds are shown today; display
          names are a Tier B / follow-up enrichment. */}
      <OrganizationMembersSection />
      {/* B2 — Recent Activity panel. Surfaces OrgAuditEvent rows (A7) so
          the customer can answer "who did what this week" without going
          to the database. */}
      <RecentActivitySection />

      </div>
    </div>
  );
}

// A6 — small footer rendered under the integration `detail` line so
// reviewers can answer "who connected this?" and "when was it last
// refreshed?" at a glance. Both ids may be null on pre-A4 connections;
// in that case we render "Unknown" rather than nothing so the absence
// is visible (not "we have data and chose not to show it").
function AttributionLine({
  attribution,
}: {
  attribution?: {
    originallyConnectedByClerkUserId?: string | null;
    lastRefreshedByClerkUserId?: string | null;
    lastTokenRefreshAt?: string | null;
    originallyConnectedBy?: { clerkUserId: string; displayName: string } | null;
    lastRefreshedBy?: { clerkUserId: string; displayName: string } | null;
  } | null;
}) {
  if (!attribution) return null;
  // B1 — prefer resolved display name; fall back to raw clerkUserId.
  // 2026-05-27: if neither is captured (legacy connections from before
  // attribution tracking), hide the whole row rather than render a
  // confidence-destroying "Connected by Unknown" string.
  const originalName =
    attribution.originallyConnectedBy?.displayName ??
    attribution.originallyConnectedByClerkUserId ??
    null;
  const refresherName =
    attribution.lastRefreshedBy?.displayName ??
    attribution.lastRefreshedByClerkUserId;
  const refreshedAt = attribution.lastTokenRefreshAt;
  const showRefresher =
    refresherName &&
    attribution.lastRefreshedByClerkUserId !==
      attribution.originallyConnectedByClerkUserId;
  if (!originalName && !showRefresher) return null;
  return (
    <div
      data-testid="connection-attribution"
      className="mt-0.5 text-2xs text-muted-foreground"
      title={attribution.originallyConnectedByClerkUserId ?? undefined}
    >
      {originalName && <>Connected by {originalName}</>}
      {showRefresher && (
        <>
          {originalName && " · "}last refreshed by {refresherName}
        </>
      )}
      {refreshedAt && originalName && (
        <> on {new Date(refreshedAt).toLocaleDateString()}</>
      )}
    </div>
  );
}

function ConfluenceIntegrationRow({
  connected,
  detail,
  href,
  attribution,
}: {
  connected: boolean;
  detail: string;
  href?: string;
  attribution?: {
    originallyConnectedByClerkUserId?: string | null;
    lastRefreshedByClerkUserId?: string | null;
    lastTokenRefreshAt?: string | null;
  };
}) {
  const api = useApi();
  const { toast } = useToast();
  const [reconnecting, setReconnecting] = useState(false);
  const [webhookExpanded, setWebhookExpanded] = useState(false);

  const handleReconnect = async () => {
    setReconnecting(true);
    // Open the popup *synchronously* before any await — browsers (Chrome/Safari)
    // block window.open after an awaited promise resolves because the user
    // gesture context is gone by then. We point it at "about:blank" first and
    // update its location once the auth URL is fetched.
    // We deliberately drop `noopener,noreferrer` — the spec says noopener
    // forces window.open to return null, which prevents us from updating the
    // popup's location after the API call resolves. The OAuth target is a
    // known trusted domain (github.com / atlassian.net), so we accept the
    // smaller noopener guarantee gap.
    const popup = window.open("about:blank", "_blank");
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/confluence/auth-url");
      if (popup) {
        popup.location.href = url;
      } else {
        // Popup blocked — fall back to same-tab redirect rather than fail silently.
        window.location.href = url;
      }
    } catch {
      popup?.close();
      toast({ title: "Failed to get Confluence auth URL", variant: "destructive" });
    } finally {
      setReconnecting(false);
    }
  };

  const iconBox = (
    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-foreground">
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2L2 7v10l10 5 10-5V7L12 2zm0 2.18L19.27 7.5 12 10.82 4.73 7.5 12 4.18zM4 8.82l7 3.5V19l-7-3.5V8.82zm9 10.18v-6.68l7-3.5V15.5l-7 3.5z" />
      </svg>
    </div>
  );

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" className="hover:opacity-70 transition-opacity">
              {iconBox}
            </a>
          ) : iconBox}
          <div>
            <div className="text-sm font-medium text-foreground">Confluence</div>
            <div className="text-xs text-muted-foreground">
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{detail}</a>
              ) : detail}
            </div>
            {connected && <AttributionLine attribution={attribution} />}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {connected && (
            <button
              onClick={handleReconnect}
              disabled={reconnecting}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
            >
              {reconnecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              Reconnect
            </button>
          )}
          {connected ? (
            <div className="flex items-center gap-1.5 text-xs font-medium text-success">
              <Check className="h-3.5 w-3.5" />
              Connected
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <X className="h-3.5 w-3.5" />
              Not connected
            </div>
          )}
        </div>
      </div>
      {/* D1 — AI-drafted suggestions consent. docBodyToLLM is a SEPARATE
          consent class from noLLMMode; the copy here must name "doc body"
          + "Anthropic Claude" so users don't conflate the two. Default OFF
          enforced by the backend; the toggle just reflects current state. */}
      {connected && <ConfluenceAiDraftsSection />}
      {/* P3.A.3 — webhook setup runbook. Only shown when Confluence is
          connected. Auto-subscription (P3.B.1) ships separately; until
          then operators paste the URL below into Confluence admin. */}
      {connected && (
        <button
          type="button"
          onClick={() => setWebhookExpanded((v) => !v)}
          aria-expanded={webhookExpanded}
          className="flex items-center justify-between border-t border-border px-4 py-2 text-left text-xs hover:bg-muted/30 transition-colors"
        >
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Webhook className="h-3 w-3" />
            Real-time updates via webhook
          </span>
          <span className="flex items-center gap-1.5">
            <span className="rounded bg-warning/10 px-1.5 py-0.5 text-2xs font-medium text-warning-foreground">
              Manual setup required
            </span>
            <ChevronDown
              className={`h-3 w-3 text-muted-foreground transition-transform ${
                webhookExpanded ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
      )}
      {connected && webhookExpanded && <ConfluenceWebhookSetup />}
    </div>
  );
}

function ConfluenceWebhookSetup() {
  const { data: me } = useMe();
  const { toast } = useToast();

  const apiBase = (import.meta.env?.VITE_API_BASE_URL as string | undefined) ?? window.location.origin;
  const orgId = me?.org.id ?? "<your-org-uuid>";
  const webhookUrl = `${apiBase}/api/v1/webhooks/confluence?orgId=${orgId}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast({ title: "Webhook URL copied" });
    } catch {
      toast({ title: "Couldn't copy — copy manually", variant: "destructive" });
    }
  };

  return (
    <div className="border-t border-border bg-surface-subtle/50 px-4 py-3 space-y-2.5">
      <p className="text-2xs leading-relaxed text-text-secondary">
        Page-edit events trigger an immediate freshness recompute. Without webhooks, doc
        changes are picked up on the next manual sync. Auto-subscription is on the roadmap;
        until then, register a webhook in your Confluence admin pointing at the URL below.
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded border border-border bg-background px-2 py-1.5 text-2xs font-mono text-foreground">
          {webhookUrl}
        </code>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleCopy}
              className="flex h-7 w-7 items-center justify-center rounded border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <Copy className="h-3 w-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            Copy URL
          </TooltipContent>
        </Tooltip>
      </div>
      <ul className="text-2xs text-text-secondary leading-relaxed list-disc pl-4 space-y-0.5">
        <li>
          Events to subscribe:{" "}
          <code className="font-mono text-foreground">page_created</code>,{" "}
          <code className="font-mono text-foreground">page_updated</code>,{" "}
          <code className="font-mono text-foreground">page_removed</code>,{" "}
          <code className="font-mono text-foreground">page_archived</code>,{" "}
          <code className="font-mono text-foreground">page_restored</code>,{" "}
          <code className="font-mono text-foreground">page_trashed</code>
        </li>
        <li>
          Signature: HMAC-SHA256 in <code className="font-mono text-foreground">X-Hub-Signature</code>{" "}
          header. Shared secret is configured server-side.
        </li>
        <li>
          <a
            href="https://developer.atlassian.com/cloud/confluence/modules/webhook/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent hover:underline inline-flex items-center gap-0.5"
          >
            Atlassian webhook docs
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </li>
      </ul>
    </div>
  );
}

function GitHubIntegrationRow({
  connected,
  detail,
  href,
  attribution,
}: {
  connected: boolean;
  detail: string;
  href?: string;
  attribution?: {
    originallyConnectedByClerkUserId?: string | null;
    lastRefreshedByClerkUserId?: string | null;
    lastTokenRefreshAt?: string | null;
  };
}) {
  const api = useApi();
  const { toast } = useToast();
  const [reconnecting, setReconnecting] = useState(false);

  const handleReconnect = async () => {
    setReconnecting(true);
    // Open the popup synchronously to dodge browser popup blockers — see the
    // matching comment in ConfluenceIntegrationRow.handleReconnect for why.
    // We deliberately drop `noopener,noreferrer` — the spec says noopener
    // forces window.open to return null, which prevents us from updating the
    // popup's location after the API call resolves. The OAuth target is a
    // known trusted domain (github.com / atlassian.net), so we accept the
    // smaller noopener guarantee gap.
    const popup = window.open("about:blank", "_blank");
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/github/install-url");
      localStorage.setItem("github_reconnect_pending", "1");
      if (popup) {
        popup.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch {
      popup?.close();
      toast({ title: "Failed to get GitHub install URL", variant: "destructive" });
    } finally {
      setReconnecting(false);
    }
  };

  const iconBox = (
    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-foreground">
      <Github className="h-4 w-4" />
    </div>
  );

  return (
    <div className="flex items-center justify-between px-4 py-3">
      <div className="flex items-center gap-3">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:opacity-70 transition-opacity">
            {iconBox}
          </a>
        ) : iconBox}
        <div>
          <div className="text-sm font-medium text-foreground">GitHub</div>
          <div className="text-xs text-muted-foreground">
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{detail}</a>
            ) : detail}
          </div>
          {connected && <AttributionLine attribution={attribution} />}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {connected && (
          <button
            onClick={handleReconnect}
            disabled={reconnecting}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            {reconnecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            Reconnect
          </button>
        )}
        {connected ? (
          <div className="flex items-center gap-1.5 text-xs font-medium text-success">
            <Check className="h-3.5 w-3.5" />
            Connected
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <X className="h-3.5 w-3.5" />
            Not connected
          </div>
        )}
      </div>
    </div>
  );
}

// B2 — surfaces OrgAuditEvent rows (A7) so the customer can see "who
// did what this week" without DB access. Last 20 events, action chip,
// actor name, relative time.
// Pilot feedback 2026-05-27 — the raw machine action strings
// (`confluence.sync.requested` etc) are devops jargon, not customer
// signal. Map known actions to sentence-cased human labels; fall back
// to a humanized split for unknown values so we never render a bare
// machine string. The full action string lives in the row's `title`
// attribute for support / debugging.
const AUDIT_ACTION_LABELS: Record<string, string> = {
  "org.created": "Organization created",
  "org.clerk_linked": "Linked to Clerk organization",
  "org.member.seeded": "Member added (dev seed)",
  "member.removed": "Member removed",
  "member.role.changed": "Member role changed",
  "github.connected": "GitHub connected",
  "github.sync.requested": "GitHub sync started",
  "confluence.sync.requested": "Confluence sync started",
  "confluence.sync.cancelled": "Confluence sync cancelled",
  "repo.deleted": "Repository removed",
  "repo.sync.requested": "Repository sync started",
  "sync.requested": "Sync started",
  "settings.freshness.updated": "Freshness settings updated",
  "settings.slack.updated": "Slack settings updated",
  "settings.llm_features.updated": "AI features updated",
  "doc_source.evergreen.toggled": "Evergreen flag changed",
  "doc_source.macro_strip.toggled": "Macro-strip setting changed",
  "champion.created": "Champion assigned",
  "champion.deleted": "Champion removed",
  "proposal.approved": "Doc update approved",
  "proposal.dismissed": "Doc update dismissed",
  "proposal.draft.retried": "Draft retry requested",
};

function humanizeAuditAction(action: string): string {
  const known = AUDIT_ACTION_LABELS[action];
  if (known) return known;
  // Fallback: "x.y.z" → "X y z". Replace underscores with spaces too.
  const words = action.replace(/_/g, " ").split(".").join(" ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Initial-row cap on Recent activity. The full list lives behind a
// "Show all N events" toggle so a busy org's audit trail doesn't push
// every other Settings section below the fold. Most users only need
// the last handful of mutations at a glance.
const RECENT_ACTIVITY_INITIAL_ROWS = 5;

function RecentActivitySection() {
  const { data, isLoading, isError } = useAuditEvents();
  const items = data?.items ?? [];
  const [expanded, setExpanded] = useState(false);
  const hasMore = items.length > RECENT_ACTIVITY_INITIAL_ROWS;
  const displayed = expanded
    ? items
    : items.slice(0, RECENT_ACTIVITY_INITIAL_ROWS);
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">Recent activity</h2>
        {!isLoading && !isError && (
          <span className="text-2xs text-muted-foreground">
            {items.length} {items.length === 1 ? "event" : "events"}
          </span>
        )}
      </div>
      {isLoading ? (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin mx-auto mb-2" />
          Loading activity…
        </div>
      ) : isError ? (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          Failed to load activity.
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          No activity yet. Mutations like settings changes and sync triggers
          will appear here as they happen.
        </div>
      ) : (
        <>
          <div className="divide-y divide-border">
            {displayed.map((ev) => (
              <div
                key={ev.id}
                data-testid="audit-event-row"
                className="px-4 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-foreground flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span title={ev.action}>{humanizeAuditAction(ev.action)}</span>
                    {ev.actor && (
                      <span title={ev.actor.clerkUserId} className="truncate text-muted-foreground font-normal">
                        by {ev.actor.displayName}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-2xs text-muted-foreground whitespace-nowrap">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
          {hasMore && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              data-testid="recent-activity-toggle"
              className="w-full border-t border-border px-4 py-2 text-xs text-muted-foreground hover:bg-muted/40 transition-colors flex items-center justify-center gap-1.5"
            >
              <ChevronDown
                className={`h-3 w-3 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
              />
              {expanded
                ? "Show fewer"
                : `Show all ${items.length} events`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

// A8 — replaces the "coming soon" placeholder with a real members list.
// One row per OrganizationMember, including deactivated rows. Empty
// state nudges the user to add teammates via Clerk — Tier A relies on
// the Clerk webhook (A2) to sync membership and does not ship its own
// invite flow.
function OrganizationMembersSection() {
  const { data, isLoading, isError } = useTeamMembers();
  const members = data?.members;
  const memberCap = data?.memberCap ?? 5;
  const membersActive = data?.membersActive ?? 0;
  const { data: me } = useMe();
  const updateRole = useUpdateMemberRole();
  // B10/B11 — UI gating: Owner-only buttons. Backend re-checks via
  // requireRole so this is convenience, not security.
  const isOwner = me?.membership?.role === "Owner";
  const onlyOwner =
    !isLoading && !isError && (members?.length ?? 0) <= 1;
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">Organization members</h2>
        {!isLoading && !isError && (
          <span
            className="text-2xs tabular-nums"
            data-testid="org-members-cap"
          >
            <span
              className={
                membersActive >= memberCap
                  ? "text-amber-600 dark:text-amber-500 font-medium"
                  : "text-foreground"
              }
            >
              {membersActive}
            </span>
            <span className="text-muted-foreground">
              {" / "}{memberCap} members
            </span>
          </span>
        )}
      </div>
      {isLoading ? (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin mx-auto mb-2" />
          Loading members…
        </div>
      ) : isError ? (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          Failed to load members.
        </div>
      ) : onlyOwner ? (
        <div className="px-4 py-6 text-center">
          <Users className="h-5 w-5 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">
            You're the only member right now. Invite teammates in your Clerk
            organization — they'll appear here once they accept.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {members?.map((m) => {
            // When Clerk has no name set, the resolver falls back to
            // the email — which then duplicates between the name + meta
            // lines. Skip the meta line in that case so the row reads
            // as one identity, not two.
            const showEmail = m.email && m.email !== m.displayName;
            return (
              <div
                key={m.id}
                data-testid="team-member-row"
                className="px-4 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div
                    className={`text-sm font-medium truncate ${
                      m.deactivatedAt ? "text-muted-foreground" : "text-foreground"
                    }`}
                    title={m.clerkUserId}
                  >
                    {m.displayName ?? m.clerkUserId}
                  </div>
                  {showEmail && (
                    <div className="text-2xs text-muted-foreground truncate">
                      {m.email}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <RoleChip role={m.role} />
                  {m.deactivatedAt && (
                    <span className="text-2xs font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                      Deactivated
                    </span>
                  )}
                  {isOwner && !m.deactivatedAt && m.clerkUserId !== me?.userId && m.role === "Viewer" && (
                    <button
                      onClick={() => updateRole.mutate({ id: m.id, role: "Approver" })}
                      disabled={updateRole.isPending}
                      className="text-2xs px-1.5 py-0.5 border border-border rounded hover:bg-muted transition-colors disabled:opacity-50"
                    >
                      Promote
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// S2.2 — role chip used in the members list. Owner is the powerful
// role (success tone), Approver is the everyday reviewer (accent), and
// Viewer is read-only (muted). Colors mirror the StatusBadge palette in
// ReviewQueuePage so the visual language stays consistent.
const ROLE_CHIP_STYLE: Record<"Owner" | "Approver" | "Viewer", string> = {
  Owner: "text-success bg-success/10 border-success/20",
  Approver: "text-accent bg-accent/10 border-accent/20",
  Viewer: "text-muted-foreground bg-surface-subtle border-border",
};

function RoleChip({ role }: { role: "Owner" | "Approver" | "Viewer" }) {
  return (
    <span
      data-testid={`role-chip-${role.toLowerCase()}`}
      data-role={role}
      className={`shrink-0 rounded border px-1.5 py-0.5 text-2xs font-medium ${ROLE_CHIP_STYLE[role]}`}
    >
      {role}
    </span>
  );
}

