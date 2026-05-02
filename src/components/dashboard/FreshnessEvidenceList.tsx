import { ExternalLink, GitCommit, AlertTriangle } from "lucide-react";
import type {
  FreshnessEvidenceEvent,
  FreshnessEvidenceSignal,
  SpecChangeType,
} from "@/hooks/useFreshnessDetail";

// P1.4d — bullet-list rendering of the freshness decision's evidence.
//
// Each row is a deterministic record from the engine's event log:
//  • SpecChangeSignal — "endpoint POST /orders removed in commit a1b2c3d"
//  • RepoChangeEvent  — "src/handlers.ts modified in commit f6d4ee2"
//
// Used under each freshness state on the page-detail view to make
// "this is stale because…" auditable at a glance.

const BREAKING: ReadonlySet<SpecChangeType> = new Set([
  "endpoint_removed",
  "param_required_added",
  "response_shape_changed",
  "auth_requirement_changed",
  "schema_field_type_changed",
]);

const CHANGE_LABEL: Record<SpecChangeType, string> = {
  endpoint_added: "Endpoint added",
  endpoint_removed: "Endpoint removed",
  param_added: "Param added",
  param_removed: "Param removed",
  param_required_added: "Required param added",
  response_shape_changed: "Response shape changed",
  schema_field_added: "Schema field added",
  schema_field_removed: "Schema field removed",
  schema_field_type_changed: "Schema field type changed",
  auth_requirement_changed: "Auth requirement changed",
};

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function repoUrl(repoFullName: string, commitSha: string, prNumber: number | null) {
  const base = `https://github.com/${repoFullName}`;
  return prNumber ? `${base}/pull/${prNumber}` : `${base}/commit/${commitSha}`;
}

function relativeDate(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const days = Math.floor(ms / 86400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

interface Props {
  events: FreshnessEvidenceEvent[];
  signals: FreshnessEvidenceSignal[];
  truncated?: { events: boolean; signals: boolean };
}

export function FreshnessEvidenceList({ events, signals, truncated }: Props) {
  if (events.length === 0 && signals.length === 0) {
    return (
      <p className="text-sm text-muted-foreground italic">
        No supporting evidence recorded for this state.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {signals.length > 0 && (
        <ul className="space-y-2">
          {signals.map((s) => (
            <li
              key={s.id}
              className="flex items-start gap-2 rounded-md border border-destructive/15 bg-destructive/5 p-2 text-sm"
            >
              <AlertTriangle
                aria-hidden
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  BREAKING.has(s.changeType) ? "text-destructive" : "text-muted-foreground"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{CHANGE_LABEL[s.changeType]}</span>
                  <code className="rounded bg-surface-subtle px-1 text-xs">{s.pointer}</code>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {s.authorLogin ? `@${s.authorLogin}` : "unknown author"}
                  {" · "}
                  <a
                    className="inline-flex items-center gap-0.5 underline hover:text-foreground"
                    href={repoUrl(s.repoFullName, s.commitSha, s.prNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {s.prNumber ? `PR #${s.prNumber}` : shortSha(s.commitSha)}
                    <ExternalLink aria-hidden className="h-3 w-3" />
                  </a>
                  {" · "}
                  {relativeDate(s.authoredAt)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {events.length > 0 && (
        <ul className="space-y-2">
          {events.map((e) => (
            <li
              key={e.id}
              className="flex items-start gap-2 rounded-md border border-border bg-surface-subtle/50 p-2 text-sm"
            >
              <GitCommit aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <code className="rounded bg-surface-subtle px-1 text-xs">{shortSha(e.commitSha)}</code>
                  <span className="text-muted-foreground text-xs">{e.repoFullName}</span>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {e.authorLogin ? `@${e.authorLogin}` : "unknown author"}
                  {" · "}
                  <a
                    className="inline-flex items-center gap-0.5 underline hover:text-foreground"
                    href={repoUrl(e.repoFullName, e.commitSha, e.prNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {e.prNumber ? `PR #${e.prNumber}` : shortSha(e.commitSha)}
                    <ExternalLink aria-hidden className="h-3 w-3" />
                  </a>
                  {" · "}
                  {relativeDate(e.authoredAt)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {truncated && (truncated.events || truncated.signals) && (
        <p className="text-xs text-muted-foreground italic">
          Showing the most recent 20. Older evidence is preserved in the database
          but not surfaced here.
        </p>
      )}
    </div>
  );
}
