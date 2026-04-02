import { useState, useEffect, useCallback } from "react";
import { Github, ExternalLink, Check, Loader2 } from "lucide-react";
import { useApi } from "@/hooks/useApi";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

interface Status {
  githubConnected: boolean;
  confluenceConnected: boolean;
}

export default function IntegrationGate({ children }: { children: React.ReactNode }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [githubLoading, setGithubLoading] = useState(false);
  const [confluenceLoading, setConfluenceLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    const [github, confluence] = await Promise.allSettled([
      api.get<{ connected: boolean }>("/api/v1/github/status"),
      api.get<{ connected: boolean }>("/api/v1/confluence/status"),
    ]);
    setStatus({
      githubConnected: github.status === "fulfilled" && github.value.connected,
      confluenceConnected: confluence.status === "fulfilled" && confluence.value.connected,
    });
  }, [api]);

  // Initial status check
  useEffect(() => {
    fetchStatus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle GitHub installation callback (?installation_id=xxx)
  useEffect(() => {
    const installationId = searchParams.get("installation_id");
    if (!installationId) return;
    setGithubLoading(true);
    setSearchParams({}, { replace: true });
    api
      .post("/api/v1/orgs", { name: "My Organization" })
      .catch(() => {})
      .then(() =>
        api.post("/api/v1/github/callback", { installationId: Number(installationId) })
      )
      .then(() => {
        setStatus((s) => s ? { ...s, githubConnected: true } : s);
        queryClient.invalidateQueries({ queryKey: ["settings"] });
        queryClient.invalidateQueries({ queryKey: ["repos"] });
      })
      .catch(() => {})
      .finally(() => setGithubLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle Confluence OAuth callback (?confluence_connected=true)
  useEffect(() => {
    if (!searchParams.get("confluence_connected")) return;
    setSearchParams({}, { replace: true });
    setStatus((s) => s ? { ...s, confluenceConnected: true } : s);
    queryClient.invalidateQueries({ queryKey: ["settings"] });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInstallGitHub = useCallback(async () => {
    setGithubLoading(true);
    await api.post("/api/v1/orgs", { name: "My Organization" }).catch(() => {});
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/github/install-url");
      window.location.href = url;
    } catch {
      setGithubLoading(false);
    }
  }, [api]);

  const handleConnectConfluence = useCallback(async () => {
    setConfluenceLoading(true);
    try {
      const { url } = await api.get<{ url: string }>("/api/v1/confluence/auth-url");
      window.location.href = url;
    } catch {
      setConfluenceLoading(false);
    }
  }, [api]);

  // Still loading initial status
  if (status === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Both connected — render dashboard normally
  if (status.githubConnected && status.confluenceConnected) {
    return <>{children}</>;
  }

  // Blocking modal overlay
  return (
    <>
      {/* Blurred dashboard behind the modal */}
      <div className="pointer-events-none select-none opacity-20 blur-sm">{children}</div>

      {/* Modal */}
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-lg">
          <h2 className="text-lg font-semibold text-card-foreground mb-1">Complete setup to continue</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Connect your GitHub and Confluence to start tracking documentation freshness.
          </p>

          <div className="space-y-4">
            {/* GitHub */}
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-foreground text-background">
                  <Github className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-medium text-foreground">GitHub</div>
                  <div className="text-xs text-muted-foreground">
                    {status.githubConnected ? "Connected" : "Not connected"}
                  </div>
                </div>
              </div>
              {status.githubConnected ? (
                <Check className="h-4 w-4 text-green-500" />
              ) : (
                <button
                  onClick={handleInstallGitHub}
                  disabled={githubLoading}
                  className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {githubLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <>
                      Connect <ExternalLink className="h-3 w-3" />
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Confluence */}
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L2 7v10l10 5 10-5V7L12 2zm0 2.18L19.27 7.5 12 10.82 4.73 7.5 12 4.18zM4 8.82l7 3.5V19l-7-3.5V8.82zm9 10.18v-6.68l7-3.5V15.5l-7 3.5z" />
                  </svg>
                </div>
                <div>
                  <div className="text-sm font-medium text-foreground">Confluence</div>
                  <div className="text-xs text-muted-foreground">
                    {status.confluenceConnected ? "Connected" : "Not connected"}
                  </div>
                </div>
              </div>
              {status.confluenceConnected ? (
                <Check className="h-4 w-4 text-green-500" />
              ) : (
                <button
                  onClick={handleConnectConfluence}
                  disabled={confluenceLoading}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {confluenceLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <>
                      Connect <ExternalLink className="h-3 w-3" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
