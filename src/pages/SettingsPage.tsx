import { Check, RefreshCw, Users, Github, X, Trash2, ExternalLink, RotateCcw, Loader2 } from "lucide-react";
import { useDensity, type Density } from "@/hooks/useDensity";
import { useSettings } from "@/hooks/useSettings";
import { useRepos, useDeleteRepo, useSyncRepo } from "@/hooks/useRepos";
import { useApi } from "@/hooks/useApi";
import { useState, useEffect, useRef } from "react";

const densityOptions: { value: Density; label: string; description: string; lineCount: number; gap: string }[] = [
  { value: "compact",     label: "Compact",     description: "More rows visible",   lineCount: 5, gap: "gap-[3px]" },
  { value: "default",     label: "Default",     description: "Balanced",            lineCount: 4, gap: "gap-[5px]" },
  { value: "comfortable", label: "Comfortable", description: "More breathing room", lineCount: 3, gap: "gap-[7px]" },
];

export default function SettingsPage() {
  const { density, setDensity } = useDensity();
  const { data: settings } = useSettings();
  const deleteRepo = useDeleteRepo();
  const syncRepo = useSyncRepo();
  const api = useApi();
  const [syncing, setSyncing] = useState(false);
  const [syncingRepos, setSyncingRepos] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showSyncHint, setShowSyncHint] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const syncStartedAt = useRef<Date | null>(null);

  const { data: repos } = useRepos({ refetchInterval: isPolling ? 3000 : false });

  // Stop polling once any repo has been synced after we triggered the job
  useEffect(() => {
    if (!isPolling || !repos) return;
    const synced = repos.some(
      (r) => r.lastSyncedAt && new Date(r.lastSyncedAt) > (syncStartedAt.current ?? new Date(0)),
    );
    if (synced) setIsPolling(false);
  }, [repos, isPolling]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await api.post("/api/v1/sync", {});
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
      await api.post("/api/v1/github/sync-repos", {});
      setShowSyncHint(false);
      syncStartedAt.current = new Date();
      setIsPolling(true);
      // Safety timeout: stop polling after 90s regardless
      setTimeout(() => setIsPolling(false), 90_000);
    } finally {
      setSyncingRepos(false);
    }
  };

  const handleDeleteRepo = async (repoId: string) => {
    await deleteRepo.mutateAsync(repoId);
    setConfirmDeleteId(null);
  };

  return (
    <div className="max-w-2xl space-y-5">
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
          <IntegrationRow
            icon={<Github className="h-4 w-4" />}
            name="GitHub"
            connected={!!settings?.github.connected}
            detail={settings?.github.connected ? settings.github.accountLogin ?? "Connected" : "Not connected"}
            href={settings?.github.connected
              ? settings.github.accountLogin
                ? `https://github.com/${settings.github.accountLogin}`
                : settings.github.installationId
                  ? `https://github.com/settings/installations/${settings.github.installationId}`
                  : undefined
              : undefined}
          />
          <IntegrationRow
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L2 7v10l10 5 10-5V7L12 2zm0 2.18L19.27 7.5 12 10.82 4.73 7.5 12 4.18zM4 8.82l7 3.5V19l-7-3.5V8.82zm9 10.18v-6.68l7-3.5V15.5l-7 3.5z" />
              </svg>
            }
            name="Confluence"
            connected={!!settings?.confluence.connected}
            detail={settings?.confluence.connected ? settings.confluence.siteUrl ?? "Connected" : "Not connected"}
            href={settings?.confluence.connected && settings.confluence.siteUrl ? `${settings.confluence.siteUrl}/wiki` : undefined}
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
            {showSyncHint && (
              <button
                onClick={handleSyncRepos}
                disabled={syncingRepos}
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
            <button
              onClick={handleManageRepos}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              <ExternalLink className="h-3 w-3" />
              Manage access on GitHub
            </button>
          </div>
        </div>

        {!repos || repos.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            No repositories indexed yet.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {repos.map((repo) => (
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
                        ? ` · synced ${new Date(repo.lastSyncedAt).toLocaleDateString()}`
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
                      <button
                        onClick={() => syncRepo.mutate(repo.id)}
                        disabled={syncRepo.isPending && syncRepo.variables === repo.id}
                        title="Re-sync this repo"
                        className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
                      >
                        <RotateCcw className={`h-3.5 w-3.5 ${syncRepo.isPending && syncRepo.variables === repo.id ? "animate-spin" : ""}`} />
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(repo.id)}
                        title="Remove repository"
                        className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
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
                {settings?.confluence.lastSyncedAt
                  ? new Date(settings.confluence.lastSyncedAt).toLocaleString()
                  : "Never"}
              </div>
            </div>
            <button
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Re-sync now"}
            </button>
          </div>
        </div>
      </section>

      {/* Members placeholder */}
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Organization members</h2>
        </div>
        <div className="px-4 py-6 text-center">
          <Users className="h-5 w-5 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">
            Team management and champion assignments coming soon.
          </p>
        </div>
      </section>
    </div>
  );
}

function IntegrationRow({
  icon,
  name,
  detail,
  connected,
  href,
}: {
  icon: React.ReactNode;
  name: string;
  detail: string;
  connected: boolean;
  href?: string;
}) {
  const iconBox = (
    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-foreground">
      {icon}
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
          <div className="text-sm font-medium text-foreground">{name}</div>
          <div className="text-xs text-muted-foreground">
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {detail}
              </a>
            ) : detail}
          </div>
        </div>
      </div>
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
  );
}
