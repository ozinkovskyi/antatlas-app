import { CheckCircle2, Clock, XCircle, Loader2 } from "lucide-react";
import { useRepoSyncRuns, type FreshnessSkipReason } from "@/hooks/useRepos";

const SKIP_REASON_SHORT: Record<FreshnessSkipReason, string> = {
  NO_DOC_SOURCE: "no DocSource",
  NO_TRUSTED_MATCH: "no trusted match",
  MATCH_UNTRUSTED_MID_COMPUTE: "match race",
  NO_RELEVANT_EVENTS: "no relevant events",
  NO_TRANSITION: "no state transition",
  DEDUP_OPEN_PROPOSAL: "open proposal dedup",
};

function StatusIcon({ status }: { status: string }) {
  if (status === "done") return <CheckCircle2 className="h-3.5 w-3.5 text-success" />;
  if (status === "failed") return <XCircle className="h-3.5 w-3.5 text-destructive" />;
  if (status === "active") return <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />;
  return <Clock className="h-3.5 w-3.5 text-muted-foreground" />;
}

function formatDuration(start: string, end: string | null): string {
  if (!end) return "in flight";
  const ms = new Date(end).getTime() - new Date(start).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export function RepoSyncTimeline({ repoId }: { repoId: string }) {
  const { data, isLoading, error } = useRepoSyncRuns(repoId);

  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="sync-timeline-loading">
        Loading sync history…
      </p>
    );
  }
  if (error) {
    return (
      <p className="text-sm text-destructive" data-testid="sync-timeline-error">
        Couldn't load sync history.
      </p>
    );
  }
  const runs = data?.runs ?? [];
  if (runs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="sync-timeline-empty">
        No sync runs yet.
      </p>
    );
  }

  return (
    <ul className="space-y-1.5" data-testid="sync-timeline">
      {runs.map((run) => {
        const skipEntries = (
          Object.entries(run.skipReasons) as Array<[FreshnessSkipReason, number]>
        )
          .filter(([, n]) => n > 0)
          .sort((a, b) => b[1] - a[1]);
        return (
          <li
            key={run.id}
            data-testid={`sync-run-${run.id}`}
            className="rounded-md border border-border bg-surface-subtle/40 px-3 py-2"
          >
            <div className="flex items-center gap-2 text-sm">
              <StatusIcon status={run.status} />
              <span className="font-medium text-foreground">
                {new Date(run.startedAt).toLocaleString()}
              </span>
              <span className="text-2xs uppercase tracking-wide text-muted-foreground">
                {run.scope}
              </span>
              <span className="ml-auto text-2xs text-muted-foreground">
                {formatDuration(run.startedAt, run.completedAt)}
              </span>
            </div>
            {skipEntries.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {skipEntries.map(([reason, count]) => (
                  <span
                    key={reason}
                    data-testid={`sync-skip-${run.id}-${reason}`}
                    className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-2xs text-muted-foreground"
                  >
                    {SKIP_REASON_SHORT[reason]}
                    <span className="font-mono text-foreground">{count}</span>
                  </span>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
