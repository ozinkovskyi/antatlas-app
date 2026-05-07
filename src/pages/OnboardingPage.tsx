import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Github, ExternalLink, Check, Loader2 } from "lucide-react";
import { useApi } from "@/hooks/useApi";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { useRepos } from "@/hooks/useRepos";
import {
  isDemoMode,
  setDemoGithubConnected,
  setDemoConfluenceConnected,
} from "@/lib/demoMode";

export default function OnboardingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const api = useApi();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [githubConnected, setGithubConnected] = useState(false);
  const [confluenceConnected, setConfluenceConnected] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [confluenceLoading, setConfluenceLoading] = useState(false);

  const { data: syncJobs, hasActiveOrgSync } = useSyncStatus();
  const { data: repos } = useRepos({ refetchInterval: step === 3 ? 3000 : false });

  const activeOrgSync = syncJobs?.find((j) => j.scope === "org" && j.status === "active") ?? null;
  const latestDoneSync = syncJobs?.find((j) => j.scope === "org" && j.status === "done") ?? null;
  const syncComplete = !hasActiveOrgSync && !!latestDoneSync && step === 3;

  const repoCount = repos?.length ?? 0;
  const fileCount = repos?.reduce((sum, r) => sum + r.fileCount, 0) ?? 0;
  const syncProgress = activeOrgSync?.progress ?? (syncComplete ? 100 : 0);

  // Step 1: ensure org exists
  useEffect(() => {
    const orgName =
      searchParams.get("org") ??
      localStorage.getItem("pendingOrgName") ??
      "My Organization";
    api.post("/api/v1/orgs", { name: orgName }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 2a: handle GitHub installation redirect (?installation_id=xxx from GitHub setup_url)
  useEffect(() => {
    const installationId = searchParams.get("installation_id");
    if (!installationId) return;

    setGithubLoading(true);
    setSearchParams({}, { replace: true });

    api
      .post("/api/v1/github/callback", { installationId: Number(installationId) })
      .then(() => {
        setGithubConnected(true);
        setGithubLoading(false);
      })
      .catch(() => setGithubLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 2b: handle Confluence OAuth callback (?confluence_connected=true from backend redirect)
  useEffect(() => {
    if (!searchParams.get("confluence_connected")) return;
    setConfluenceConnected(true);
    setSearchParams({}, { replace: true });
    setStep(2);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 3: fetch current connection status from backend (previous sessions)
  useEffect(() => {
    Promise.allSettled([
      api.get<{ connected: boolean }>("/api/v1/github/status"),
      api.get<{ connected: boolean }>("/api/v1/confluence/status"),
    ]).then(([github, confluence]) => {
      const gh = github.status === "fulfilled" && github.value.connected;
      const cf = confluence.status === "fulfilled" && confluence.value.connected;
      if (gh) setGithubConnected(true);
      if (cf) setConfluenceConnected(true);
      // Already fully connected — skip onboarding
      if (gh && cf) navigate("/dashboard", { replace: true });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInstallGitHub = useCallback(async () => {
    setGithubLoading(true);
    // Demo flow stays in-place (no full-page redirect to GitHub OAuth) so the
    // user can walk every step visually instead of bouncing to a real install
    // page. The brief delay simulates the real OAuth round-trip.
    if (isDemoMode()) {
      setDemoGithubConnected();
      setTimeout(() => {
        setGithubConnected(true);
        setGithubLoading(false);
      }, 1200);
      return;
    }
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/github/install-url");
      window.location.href = url;
    } catch {
      setGithubLoading(false);
    }
  }, [api]);

  const handleConnectConfluence = useCallback(async () => {
    setConfluenceLoading(true);
    if (isDemoMode()) {
      setDemoConfluenceConnected();
      setTimeout(() => {
        setConfluenceConnected(true);
        setConfluenceLoading(false);
      }, 900);
      return;
    }
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/confluence/auth-url");
      window.location.href = url;
    } catch {
      setConfluenceLoading(false);
    }
  }, [api]);

  // Navigate to dashboard once sync completes
  useEffect(() => {
    if (!syncComplete) return;
    const timer = setTimeout(() => navigate("/dashboard"), 1500);
    return () => clearTimeout(timer);
  }, [syncComplete, navigate]);

  const stepIndicator = (
    <div className="flex items-center justify-center gap-2 mb-6">
      {[1, 2, 3].map((s) => (
        <div key={s} className="flex items-center gap-2">
          <div
            className={`h-2 w-2 rounded-full transition-colors ${
              s <= step ? "bg-primary" : "bg-border"
            }`}
          />
          {s < 3 && <div className={`h-px w-8 transition-colors ${s < step ? "bg-primary" : "bg-border"}`} />}
        </div>
      ))}
    </div>
  );

  return (
    <div className="rounded-lg border border-border bg-card p-6">
      {stepIndicator}

      {step === 1 && (
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-foreground text-background">
            <Github className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-card-foreground mb-1">Install our GitHub App</h2>
          <p className="text-sm text-muted-foreground mb-5">
            We need read access to your repositories to track code changes and detect when docs go stale.
          </p>

          {githubConnected ? (
            <div className="flex items-center justify-center gap-2 text-sm text-success font-medium mb-4">
              <Check className="h-4 w-4" />
              GitHub connected
            </div>
          ) : (
            <button
              onClick={handleInstallGitHub}
              disabled={githubLoading}
              className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 transition-opacity active:scale-[0.98] mb-4 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {githubLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Github className="h-4 w-4" />}
              Install GitHub App
              {!githubLoading && <ExternalLink className="h-3 w-3" />}
            </button>
          )}

          <div>
            <button
              onClick={() => setStep(2)}
              disabled={!githubConnected}
              className="rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L2 7v10l10 5 10-5V7L12 2zm0 2.18L19.27 7.5 12 10.82 4.73 7.5 12 4.18zM4 8.82l7 3.5V19l-7-3.5V8.82zm9 10.18v-6.68l7-3.5V15.5l-7 3.5z" />
            </svg>
          </div>
          <h2 className="text-base font-semibold text-card-foreground mb-1">Connect Confluence</h2>
          <p className="text-sm text-muted-foreground mb-5">
            We'll scan your Confluence spaces to map documentation to code and detect staleness.
          </p>

          {confluenceConnected ? (
            <div className="flex items-center justify-center gap-2 text-sm text-success font-medium mb-4">
              <Check className="h-4 w-4" />
              Confluence connected
            </div>
          ) : (
            <button
              onClick={handleConnectConfluence}
              disabled={confluenceLoading}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity active:scale-[0.98] mb-4 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {confluenceLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Connect Confluence
              {!confluenceLoading && <ExternalLink className="h-3 w-3" />}
            </button>
          )}

          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => setStep(1)}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            >
              Back
            </button>
            <button
              onClick={() => setStep(3)}
              disabled={!confluenceConnected}
              className="rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
            >
              Start analysis
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center">
            <Loader2 className={`h-5 w-5 text-primary ${syncComplete ? "" : "animate-spin"}`} />
          </div>
          <h2 className="text-base font-semibold text-card-foreground mb-1">
            {syncComplete ? "Analysis complete!" : "Analyzing your codebase..."}
          </h2>
          <p className="text-sm text-muted-foreground mb-6">
            {syncComplete
              ? "Redirecting to your dashboard..."
              : "This usually takes a minute or two."}
          </p>

          <div className="mb-6">
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
                style={{ width: `${syncProgress}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs text-muted-foreground text-right">{syncProgress}%</div>
          </div>

          <div className="flex justify-center gap-8">
            <div>
              <div className="text-2xl font-semibold text-foreground tabular-nums">{repoCount}</div>
              <div className="text-xs text-muted-foreground mt-0.5">repos found</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-foreground tabular-nums">{fileCount.toLocaleString()}</div>
              <div className="text-xs text-muted-foreground mt-0.5">files indexed</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
