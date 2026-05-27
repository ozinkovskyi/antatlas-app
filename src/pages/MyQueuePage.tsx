import { Link } from "react-router-dom";
import { ListChecks, Loader2, ExternalLink, AlertCircle, Sparkles } from "lucide-react";
import { useProposals } from "@/hooks/useProposals";
import { useMe } from "@/hooks/useMe";
import type { DocUpdateProposal } from "@/data/types";

// S2.1 — "My queue" lists doc-update proposals that need attention.
// 2026-05-27: backend filter `?assignedTo=me` now returns the org-wide
// open list for Owner + Approver (the acting roles); Viewer keeps the
// Champion-only filter (typically empty). The "Yours" badge still
// highlights Champion-owned rows so an Owner who is also Champion of
// a service can visually pick out their own subset.

export default function MyQueuePage() {
  const me = useMe();
  const { data: proposals, isLoading, isError } = useProposals({ assignedTo: "me" });

  const role = me.data?.membership?.role;

  return (
    <div className="space-y-5" data-testid="my-queue-page">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-foreground tracking-tight flex items-center gap-2">
            <ListChecks className="h-4 w-4" /> My queue
          </h1>
          <p className="mt-1 text-xs text-muted-foreground max-w-2xl">
            Open doc-update proposals that need attention. Approve to write
            back to the doc; dismiss if the suggested change is wrong.
            Rows you Champion are marked with the "Yours" badge.
          </p>
        </div>
        {role && (
          <span
            data-testid="my-queue-role-chip"
            className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-2xs font-medium text-muted-foreground"
          >
            Your role: <span className="text-foreground">{role}</span>
          </span>
        )}
      </header>

      {isLoading ? (
        <div
          data-testid="my-queue-loading"
          className="flex items-center justify-center py-16 text-xs text-muted-foreground"
        >
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading your queue…
        </div>
      ) : isError ? (
        <div
          data-testid="my-queue-error"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          Failed to load your queue. Try refreshing the page.
        </div>
      ) : !proposals || proposals.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="space-y-2" data-testid="my-queue-list">
          {proposals.map((p) => (
            <MyQueueRow key={p.id} proposal={p} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div
      data-testid="my-queue-empty"
      className="rounded-md border border-dashed border-border bg-surface-subtle/40 px-4 py-10 text-center"
    >
      <div className="mx-auto mb-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-success/10">
        <ListChecks className="h-4 w-4 text-success" />
      </div>
      <p className="text-xs font-semibold text-foreground">No open proposals.</p>
      <p className="mt-1 max-w-md mx-auto text-2xs text-muted-foreground">
        Nothing in the queue right now. New proposals appear here as the
        engine detects doc drift across your synced repos and Confluence
        pages.
      </p>
    </div>
  );
}

function MyQueueRow({ proposal }: { proposal: DocUpdateProposal }) {
  const stateLabel = proposal.triggeringState === "stale" ? "Stale" : "Drifting";
  const tone =
    proposal.triggeringState === "stale"
      ? "border-destructive/20 bg-destructive/5"
      : "border-warning/20 bg-warning/5";
  const drafting = proposal.draftedAt === null && proposal.draftError === null;
  const title = proposal.docSource?.title ?? "Untitled doc";
  const url = proposal.docSource?.url ?? null;
  // Deeplink into the freshness page filtered to this match's row when
  // we have a matchId. The freshness page already handles selecting a
  // row from the URL.
  const matchHref = `/dashboard?matchId=${proposal.matchId}`;

  return (
    <li
      data-testid={`my-queue-row-${proposal.id}`}
      data-state={proposal.triggeringState}
      className={`rounded-md border px-3 py-2.5 ${tone}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              data-testid={`my-queue-state-${proposal.id}`}
              className={`rounded px-1.5 py-0.5 text-2xs font-medium ${
                proposal.triggeringState === "stale"
                  ? "bg-destructive/15 text-destructive"
                  : "bg-warning/15 text-warning-foreground"
              }`}
            >
              {stateLabel}
            </span>
            {/* S2.6 — defensive: every row on this page is "yours" per
                the assignedTo=me filter, but the backend may also stamp
                isYours=false on the rare race where the user's
                championship was removed mid-request. Render the badge
                only when the API agrees so the UX stays honest. */}
            {proposal.isYours && (
              <span
                data-testid={`my-queue-yours-${proposal.id}`}
                className="inline-flex items-center gap-1 rounded border border-accent/30 bg-accent/10 px-1 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent"
              >
                Yours
              </span>
            )}
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 truncate text-xs font-semibold text-foreground hover:text-accent"
              >
                <span className="truncate">{title}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <span className="truncate text-xs font-semibold text-foreground">{title}</span>
            )}
          </div>
          {proposal.changeSummary && (
            <p className="text-2xs text-muted-foreground line-clamp-2">{proposal.changeSummary}</p>
          )}
          {drafting && (
            <p
              data-testid={`my-queue-drafting-${proposal.id}`}
              className="inline-flex items-center gap-1 text-2xs text-muted-foreground"
            >
              <Sparkles className="h-3 w-3 animate-pulse" /> Drafting suggested update…
            </p>
          )}
          {proposal.draftError && (
            <p className="inline-flex items-center gap-1 text-2xs text-warning-foreground">
              <AlertCircle className="h-3 w-3" /> Drafter abstained — open the row to see why
            </p>
          )}
        </div>
        <Link
          to={matchHref}
          data-testid={`my-queue-open-${proposal.id}`}
          className="shrink-0 rounded-md border border-border bg-card px-2.5 py-1 text-2xs font-medium text-foreground hover:bg-muted transition-colors"
        >
          Open
        </Link>
      </div>
    </li>
  );
}
