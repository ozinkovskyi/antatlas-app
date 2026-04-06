import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useApi } from "@/hooks/useApi";

export default function GitHubCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const api = useApi();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const installationId = searchParams.get("installation_id");
    const setupAction = searchParams.get("setup_action");
    if (!installationId) {
      navigate("/onboarding");
      return;
    }

    // "update" = reconnect from settings, "install" = new install
    // Also treat reinstall (new install_id replacing existing) as reconnect
    const isReconnect = setupAction === "update" || setupAction === "install" && !!localStorage.getItem("github_reconnect_pending");
    localStorage.removeItem("github_reconnect_pending");

    api
      .post("/api/v1/github/callback", { installationId: Number(installationId) })
      .then(() => {
        if (isReconnect) {
          navigate("/dashboard/settings?github_reconnected=true", { replace: true });
        } else {
          navigate("/onboarding?github_connected=true", { replace: true });
        }
      })
      .catch((err: { message?: string }) => {
        setError(err.message ?? "Failed to connect GitHub. Please try again.");
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3">
        <p className="text-sm text-destructive">{error}</p>
        <button
          onClick={() => navigate("/onboarding")}
          className="text-sm text-accent hover:underline"
        >
          Back to setup
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-screen items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Connecting GitHub...</p>
      </div>
    </div>
  );
}
