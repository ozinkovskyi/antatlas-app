import { useParams, Link } from "react-router-dom";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import {
  useRepoDiagnostics,
  type FreshnessSkipReason,
  type RepoDiagnostics,
} from "@/hooks/useRepos";
import { RepoSyncTimeline } from "@/components/dashboard/RepoSyncTimeline";

const SKIP_REASON_LABEL: Record<FreshnessSkipReason, string> = {
  NO_DOC_SOURCE: "page has no DocSource",
  NO_TRUSTED_MATCH: "no trusted match for page",
  MATCH_UNTRUSTED_MID_COMPUTE: "match became untrusted mid-compute (race)",
  NO_RELEVANT_EVENTS: "no relevant code/spec change since last doc edit",
  NO_TRANSITION: "freshness state unchanged — nothing to surface",
  DEDUP_OPEN_PROPOSAL: "an open proposal already exists for this match",
};

function Metric({ label, value, tone }: { label: string; value: number | string; tone?: "default" | "muted" | "warning" }) {
  const valueClass =
    tone === "warning"
      ? "text-destructive"
      : tone === "muted"
      ? "text-muted-foreground"
      : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-surface-subtle/40 p-3">
      <div className="text-2xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${valueClass}`}>{value}</div>
    </div>
  );
}

function diagnose(d: RepoDiagnostics): { headline: string; cta?: { label: string; to: string } } {
  const trusted = d.matches.auto_linked + d.matches.confirmed;
  if (trusted === 0 && d.matches.needs_review > 0) {
    return {
      headline: `${d.repo.name} has 0 trusted matches; ${d.matches.needs_review} ${
        d.matches.needs_review === 1 ? "match is" : "matches are"
      } stuck in needs_review. Approve to start producing proposals.`,
      cta: { label: "Open review queue", to: `/dashboard/review?repoId=${d.repo.id}` },
    };
  }
  if (trusted === 0 && d.matches.needs_review === 0) {
    return {
      headline:
        d.pagesLinked === 0
          ? `${d.repo.name} has no doc-code references at all — the linker never connected this repo to any Confluence page.`
          : `${d.repo.name} has ${d.pagesLinked} linked refs but no match scored high enough to auto-link. Lower the LLM-off mode or strengthen the doc signals (repo name in title, file path mentions, CODEOWNERS).`,
    };
  }
  const skipped = Object.values(d.lastSyncSkipReasons).reduce((a, b) => a + b, 0);
  if (skipped > 0) {
    return {
      headline: `${trusted} trusted ${trusted === 1 ? "match" : "matches"} active. Last sync skipped ${skipped} page${
        skipped === 1 ? "" : "s"
      } — see breakdown below.`,
    };
  }
  return {
    headline: `${trusted} trusted ${trusted === 1 ? "match" : "matches"} active. No skips on last sync.`,
  };
}

export default function RepoDiagnosticsPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error } = useRepoDiagnostics(id);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading diagnostics…
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 text-destructive" />
          <div>
            <div className="font-medium">Couldn't load diagnostics</div>
            <div className="text-muted-foreground">{error instanceof Error ? error.message : "Repository not found"}</div>
          </div>
        </div>
      </div>
    );
  }

  const { headline, cta } = diagnose(data);
  const skipEntries = (Object.entries(data.lastSyncSkipReasons) as Array<[FreshnessSkipReason, number]>)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-2">
        <div className="text-2xs uppercase tracking-wide text-muted-foreground">Repository diagnostics</div>
        <h1 className="text-2xl font-semibold">{data.repo.name}</h1>
        <p className="text-sm text-muted-foreground">{data.repo.fullName}</p>
      </header>

      <section className="rounded-md border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-foreground">Why isn't this repo producing proposals?</h2>
        <p className="mt-2 text-sm text-foreground">{headline}</p>
        {cta && (
          <Link
            to={cta.to}
            className="mt-3 inline-flex items-center gap-1 text-sm text-accent hover:underline"
          >
            {cta.label} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Match breakdown</h2>
        <div className="grid grid-cols-3 gap-2">
          <Metric label="Auto-linked" value={data.matches.auto_linked} />
          <Metric label="Confirmed" value={data.matches.confirmed} />
          <Metric
            label="Needs review"
            value={data.matches.needs_review}
            tone={data.matches.needs_review > 0 ? "warning" : "default"}
          />
          <Metric label="Unmapped" value={data.matches.unmapped} tone="muted" />
          <Metric label="Rejected" value={data.matches.rejected} tone="muted" />
          <Metric label="Deferred" value={data.matches.deferred} tone="muted" />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Coverage</h2>
        <div className="grid grid-cols-2 gap-2">
          <Metric label="Pages linked to this repo" value={data.pagesLinked} />
          <Metric
            label="Pages org-wide without DocSource"
            value={data.pagesWithoutDocSource}
            tone="muted"
          />
        </div>
        <p className="text-2xs text-muted-foreground">
          "Pages without DocSource" is org-scoped, not repo-scoped — it reflects Confluence ingestion completeness.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Recent sync runs</h2>
        <RepoSyncTimeline repoId={data.repo.id} />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Last sync skip reasons</h2>
        {data.lastSync ? (
          skipEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pages were skipped on the last sync ({new Date(data.lastSync.startedAt).toLocaleString()}).
            </p>
          ) : (
            <ul className="space-y-1.5">
              {skipEntries.map(([reason, count]) => (
                <li
                  key={reason}
                  className="flex items-center justify-between rounded-md border border-border bg-surface-subtle/40 px-3 py-2 text-sm"
                >
                  <span>{SKIP_REASON_LABEL[reason]}</span>
                  <span className="font-mono text-xs text-muted-foreground">{count}</span>
                </li>
              ))}
            </ul>
          )
        ) : (
          <p className="text-sm text-muted-foreground">No sync has run for this repo yet.</p>
        )}
      </section>
    </div>
  );
}
