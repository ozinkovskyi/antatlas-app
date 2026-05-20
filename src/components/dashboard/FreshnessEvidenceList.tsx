import { ExternalLink, GitCommit, AlertTriangle, Check } from "lucide-react";
import type {
  FreshnessEvidenceEvent,
  FreshnessEvidenceSignal,
  SpecChangeType,
} from "@/hooks/useFreshnessDetail";
import type { MatchStatus } from "@/data/types";
import { useApproveMatch } from "@/hooks/useMatchEvidence";
import { shortSha } from "@/lib/freshness";

// P1.4d — bullet-list rendering of the freshness decision's evidence.
//
// Each row is a deterministic record from the engine's event log:
//  • SpecChangeSignal — "endpoint POST /orders removed in commit a1b2c3d"
//  • RepoChangeEvent  — "src/handlers.ts modified in commit f6d4ee2"
//
// Used under each freshness state on the page-detail view to make
// "this is stale because…" auditable at a glance.
//
// S5.1 — breaking signal rows carry a text "BREAKING" pill (a11y: don't
// rely on color alone).
// S5.2 — a yellow caveat banner appears above the list when the evidence
// applies to an auto-linked match below the LOW_CONFIDENCE_THRESHOLD.
// S5.3 — the empty-state copy now branches on match status so the reviewer
// knows whether to confirm a low-confidence link first or just acknowledge
// "no evidence yet".

const LOW_CONFIDENCE_THRESHOLD = 0.7;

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

// Display the commit author with a graceful fallback: prefer the GitHub
// login (when GitHub resolved the commit email to an account), fall back
// to the raw git author name (always present in the commit data itself,
// and what GitHub's own UI shows when login can't be resolved). Returns
// null only when neither is available so callers can omit the phrase
// entirely instead of rendering "unknown author".
function formatAuthor(authorLogin: string | null, authorName: string | null): string | null {
  if (authorLogin) return `@${authorLogin}`;
  if (authorName) return authorName;
  return null;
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
  // S5.2/S5.3 — match metadata so we can render the caveat banner and the
  // contextualized empty state. Optional for backwards compatibility: when
  // omitted the component renders without the banner and uses the original
  // generic empty state.
  matchId?: string | null;
  matchStatus?: MatchStatus | null;
  matchConfidence?: number | null;
}

// S5.2 — caveat banner. Rendered above the evidence list when the match is
// auto-linked but the confidence is below LOW_CONFIDENCE_THRESHOLD, so the
// reviewer knows the evidence is anchored to a guess they haven't ratified.
function MatchConfidenceCaveatBanner({
  matchId,
  matchConfidence,
}: {
  matchId: string;
  matchConfidence: number;
}) {
  const approve = useApproveMatch();
  const confidence01 = matchConfidence / 100;
  return (
    <div
      data-testid="match-confidence-caveat"
      className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-sm"
    >
      <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-warning-foreground">
          This evidence applies to an auto-linked match (confidence{" "}
          {confidence01.toFixed(2)}). Confirm the link to remove this caveat.
        </p>
        <button
          type="button"
          onClick={() => approve.mutate({ matchId, reason: "approved from evidence banner" })}
          disabled={approve.isPending}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning-foreground hover:bg-warning/20 transition-colors disabled:opacity-50"
          data-testid="match-confidence-caveat-confirm"
        >
          <Check className="h-3 w-3" />
          Confirm link
        </button>
      </div>
    </div>
  );
}

// S5.3 — empty-state copy is context-sensitive on matchStatus. An unknown /
// missing match (the engine never found an anchor) is a different problem
// than a confirmed link with no upstream changes yet, and the copy should
// guide the reviewer to the right next action.
function EmptyState({
  matchId,
  matchStatus,
}: {
  matchId?: string | null;
  matchStatus?: MatchStatus | null;
}) {
  const approve = useApproveMatch();
  if (matchStatus === "unmapped" || matchStatus === "needs_review" || (matchId && !matchStatus)) {
    return (
      <div
        data-testid="evidence-empty-unmapped"
        className="flex items-start gap-2 rounded-md border border-muted-foreground/15 bg-muted/30 p-2.5 text-sm"
      >
        <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          Match confidence too low — confirm the link first to see evidence.
        </p>
      </div>
    );
  }
  if (matchStatus === "auto_linked" && matchId) {
    return (
      <div
        data-testid="evidence-empty-auto"
        className="flex flex-col gap-2 rounded-md border border-muted-foreground/15 bg-muted/30 p-2.5 text-sm"
      >
        <p className="text-sm text-muted-foreground">
          No drift recorded yet on this auto-linked match. Confirm the link
          when you've reviewed it.
        </p>
        <button
          type="button"
          onClick={() => approve.mutate({ matchId, reason: "approved from empty evidence state" })}
          disabled={approve.isPending}
          className="self-start inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent hover:bg-accent/20 transition-colors disabled:opacity-50"
          data-testid="evidence-empty-auto-confirm"
        >
          <Check className="h-3 w-3" />
          Confirm link
        </button>
      </div>
    );
  }
  return (
    <p
      data-testid="evidence-empty-default"
      className="text-sm text-muted-foreground italic"
    >
      No supporting evidence recorded for this state.
    </p>
  );
}

export function FreshnessEvidenceList({
  events,
  signals,
  truncated,
  matchId,
  matchStatus,
  matchConfidence,
}: Props) {
  // S5.2 — banner is shown only when an evidence row IS being rendered.
  // The empty state has its own context-sensitive guidance (see EmptyState).
  const showCaveatBanner =
    matchStatus === "auto_linked" &&
    matchId !== null &&
    matchId !== undefined &&
    typeof matchConfidence === "number" &&
    matchConfidence / 100 < LOW_CONFIDENCE_THRESHOLD;

  if (events.length === 0 && signals.length === 0) {
    return <EmptyState matchId={matchId} matchStatus={matchStatus} />;
  }

  return (
    <div className="space-y-3">
      {showCaveatBanner && (
        <MatchConfidenceCaveatBanner
          matchId={matchId as string}
          matchConfidence={matchConfidence as number}
        />
      )}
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
                  {BREAKING.has(s.changeType) && (
                    <span
                      data-testid="breaking-pill"
                      className="inline-flex items-center rounded border border-destructive/60 bg-destructive/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-destructive"
                    >
                      Breaking
                    </span>
                  )}
                  <code className="rounded bg-surface-subtle px-1 text-xs">{s.pointer}</code>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {(() => {
                    const author = formatAuthor(s.authorLogin, s.authorName);
                    return author ? <>{author}{" · "}</> : null;
                  })()}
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
                {(s.before || s.after) && (
                  <details data-testid={`spec-diff-${s.id}`} className="mt-2 text-2xs">
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                      Show diff
                    </summary>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <div>
                        <div className="text-2xs uppercase tracking-wide text-muted-foreground">Before</div>
                        <pre className="mt-1 overflow-x-auto rounded border border-border bg-surface-subtle/60 p-2 font-mono text-2xs">
                          {s.before == null ? "—" : JSON.stringify(s.before, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <div className="text-2xs uppercase tracking-wide text-muted-foreground">After</div>
                        <pre className="mt-1 overflow-x-auto rounded border border-border bg-surface-subtle/60 p-2 font-mono text-2xs">
                          {s.after == null ? "—" : JSON.stringify(s.after, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </details>
                )}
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
                  <span className="text-xs font-medium text-foreground">{e.repoFullName}</span>
                  <a
                    className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                    href={repoUrl(e.repoFullName, e.commitSha, e.prNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {e.prNumber ? `PR #${e.prNumber}` : shortSha(e.commitSha)}
                  </a>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
                  {(() => {
                    const author = formatAuthor(e.authorLogin, e.authorName);
                    return author ? (
                      <>
                        <span className="text-foreground/80">{author}</span>
                        <span aria-hidden>·</span>
                      </>
                    ) : null;
                  })()}
                  <time dateTime={e.authoredAt} title={new Date(e.authoredAt).toLocaleString()}>
                    {relativeDate(e.authoredAt)}
                  </time>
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
