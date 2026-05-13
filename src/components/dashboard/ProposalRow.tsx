import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Lock, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProposalDiffView } from "@/components/dashboard/ProposalDiffView";
import { useApproveProposal, useProposalDetail } from "@/hooks/useProposals";
import { useLlmFeatures } from "@/hooks/useLlmFeatures";
import { useToast } from "@/hooks/use-toast";
import { DISMISS_CATEGORIES, type DismissCategory, type DocUpdateProposal } from "@/data/types";
import type { MatchStatus } from "@/data/types";

// E3 — ProposalRow renders a single doc-update proposal in the
// DetailPanel's "Suggested updates" group. F3a contract: Approve is
// greyed (write-back deferred to F2 + G2 enablement). Reject is a
// structured dropdown so the eval-grading script (G1) can compute
// accept-rate without parsing free-text. View diff lazy-loads
// ProposalDetail.

const DRAFT_ABSTAIN_COPY: Record<NonNullable<DocUpdateProposal["draftError"]>, string> = {
  "no-consent":
    "AntAtlas hasn't been allowed to send doc bodies to Claude. Toggle on in Settings → Confluence to enable AI drafts.",
  "low-confidence": "The drafter wasn't confident enough to suggest a body.",
  evergreen: "This doc is marked evergreen — the drafter never edits evergreen docs.",
  "macro-bearing":
    "This page contains Confluence macros, so the drafter abstained to avoid stripping them.",
  oversized: "The page is larger than the drafter's 50KB working limit.",
  "budget-exhausted":
    "The hourly drafting budget for this org is exhausted. Try again in a while.",
  "invalid-output": "The drafter returned an invalid body and abstained.",
};

const DISMISS_CATEGORY_LABEL: Record<DismissCategory, string> = {
  "wrong-scope": "Wrong scope — the doc doesn't cover this code",
  "low-confidence": "Low confidence — the draft doesn't reflect reality",
  "out-of-date": "Out of date — info is no longer relevant",
  other: "Other reason",
};

export interface ProposalRowProps {
  proposal: DocUpdateProposal;
  matchStatus?: MatchStatus | null;
  matchConfidence?: number | null;
  onDismiss: (input: { reason: string; category: DismissCategory }) => void;
  pending: boolean;
}

export function ProposalRow({
  proposal,
  matchStatus,
  onDismiss,
  pending,
}: ProposalRowProps) {
  const [diffOpen, setDiffOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const detail = useProposalDetail(diffOpen ? proposal.id : null);
  const llmFeatures = useLlmFeatures();
  const approve = useApproveProposal();
  const { toast } = useToast();

  const tone =
    proposal.triggeringState === "stale"
      ? "border-destructive/15 bg-destructive/5"
      : "border-warning/15 bg-warning/5";
  const stateLabel = proposal.triggeringState === "stale" ? "Stale" : "Drifting";
  const commits = proposal.relatedCommits ?? [];

  const consentGranted = !!llmFeatures.data?.docBodyToLLM;
  // F2 — the API surfaces the env-flag state via /settings/llm-features.
  // The Approve button gates on this in addition to the per-org consent.
  const writebackEnabled = !!llmFeatures.data?.confluenceWritebackEnabled;
  const matchIsTrusted = matchStatus === "auto_linked" || matchStatus === "confirmed";
  const isApplying = proposal.status === "applying";
  const isApplied = proposal.status === "applied";
  const isSuperseded = proposal.status === "superseded";
  const hasApplyError = !!proposal.applyError;
  // `draftedAt` is the authoritative "we have a draft" signal. The list
  // response omits `draftBody` (payload size), so we can't rely on it here.
  const hasDraft = proposal.draftedAt != null;

  const approveDisabled =
    !hasDraft ||
    !consentGranted ||
    !matchIsTrusted ||
    isApplying ||
    isApplied ||
    isSuperseded ||
    !writebackEnabled;

  const approveTooltip = !hasDraft
    ? "No draft body to apply yet."
    : !consentGranted
      ? "Turn on 'Allow doc bodies to Claude' in Settings → Confluence."
      : !matchIsTrusted
        ? "The underlying doc-code match needs to be confirmed first."
        : !writebackEnabled
          ? "Confluence write-back ships in F3b after the eval gate clears."
          : isApplying
            ? "Applying…"
            : isApplied
              ? "Already applied."
              : isSuperseded
                ? "Proposal was superseded by a newer one."
                : "";

  function handleApprove() {
    approve.mutate(
      { id: proposal.id },
      {
        onError: () =>
          toast({ title: "Failed to start apply", variant: "destructive" }),
      },
    );
  }

  function handleReject(category: DismissCategory) {
    onDismiss({ category, reason: DISMISS_CATEGORY_LABEL[category] });
    setRejectOpen(false);
  }

  return (
    <div
      data-testid="proposal-row"
      data-proposal-id={proposal.id}
      data-triggering-state={proposal.triggeringState}
      data-proposal-status={proposal.status}
      className={`rounded-lg border ${tone} px-3 py-2 space-y-2`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-wider">{stateLabel}</span>
        <span className="text-2xs text-muted-foreground">{formatRelativeMinutes(proposal.createdAt)}</span>
      </div>
      {proposal.changeSummary && (
        <p className="text-2xs text-text-secondary leading-relaxed">{proposal.changeSummary}</p>
      )}
      {commits.length > 0 && (
        <ul className="space-y-1">
          {commits.slice(0, 3).map((c) => (
            <li
              key={c.sha}
              data-testid="proposal-commit"
              data-unreachable={c.unreachable ? "true" : undefined}
              className={`text-2xs font-mono text-muted-foreground truncate ${
                c.unreachable ? "opacity-60" : ""
              }`}
              title={c.unreachable ? "This commit was force-pushed away and may not resolve on the remote" : undefined}
            >
              <span className={`text-foreground ${c.unreachable ? "line-through" : ""}`}>
                {c.sha.slice(0, 7)}
              </span>{" "}
              {c.message}
              {c.unreachable && (
                <span
                  data-testid="proposal-commit-unreachable-badge"
                  className="ml-1 inline-block rounded bg-warning/10 px-1 py-0.5 text-[10px] font-sans normal-case tracking-normal text-warning-foreground"
                >
                  unreachable
                </span>
              )}
            </li>
          ))}
          {commits.length > 3 && (
            <li className="text-2xs text-muted-foreground italic">
              +{commits.length - 3} more
            </li>
          )}
        </ul>
      )}

      {/* Draft state header line — drafted timestamp, abstain banner, or pending */}
      <DraftStateLine proposal={proposal} />

      {/* F2 — apply state surfacing. Shown for `applying`/`applied`/
          `superseded` rows, and for any row carrying an applyError. */}
      <ApplyStateLine proposal={proposal} onRetry={handleApprove} />


      {/* Inline reject category picker — shown only after user clicks Reject. */}
      {rejectOpen && (
        <div
          data-testid="proposal-reject-categories"
          className="rounded-md border border-border bg-muted/30 p-2 text-2xs"
        >
          <div className="mb-1 font-medium text-foreground">Why are you rejecting?</div>
          <div className="flex flex-wrap gap-1">
            {DISMISS_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                data-testid={`proposal-reject-${cat}`}
                onClick={() => handleReject(cat)}
                className="inline-flex items-center rounded border border-border bg-card px-2 py-0.5 text-foreground hover:bg-muted"
              >
                {DISMISS_CATEGORY_LABEL[cat]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expanded diff view */}
      {diffOpen && (
        <div data-testid="proposal-diff-container" className="mt-2">
          {detail.isLoading && (
            <div className="flex items-center gap-2 text-2xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Loading diff…
            </div>
          )}
          {detail.data && (
            <ProposalDiffView
              currentBody={detail.data.currentBody}
              draftBody={detail.data.draftBody}
              currentBodyError={detail.data.currentBodyError}
              signalCount={proposal.draftSignalIds.length}
              draftStrippedMacros={proposal.draftStrippedMacros}
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {/* View diff toggle — only meaningful when a draft exists. */}
        {hasDraft && (
          <button
            type="button"
            data-testid="proposal-view-diff"
            onClick={() => setDiffOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-2xs text-muted-foreground hover:text-foreground"
          >
            {diffOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {diffOpen ? "Hide diff" : "View diff"}
          </button>
        )}

        {/* Reject — structured categories feed the G1 eval rubric. We use a
            simple state-toggled inline list rather than a Radix dropdown
            because (a) RTL + jsdom test reliably without userEvent and (b)
            the consent-grade UX needs the categories visible-on-screen
            after the click rather than disappearing on outside-click. */}
        <button
          type="button"
          data-testid="proposal-reject"
          disabled={pending}
          aria-expanded={rejectOpen}
          onClick={() => setRejectOpen((v) => !v)}
          className="text-2xs text-muted-foreground hover:text-foreground disabled:opacity-40"
        >
          {rejectOpen ? "Cancel reject" : "Reject"}
        </button>

        {/* Approve button — F3a: always disabled. The tooltip explains why
            (no draft / no consent / writeback not yet enabled). */}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-block">
              <button
                type="button"
                data-testid="proposal-approve"
                disabled={approveDisabled || approve.isPending}
                onClick={handleApprove}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {approve.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                Approve & write draft to Confluence
              </button>
            </span>
          </TooltipTrigger>
          {approveTooltip && (
            <TooltipContent side="top" className="max-w-xs text-xs">
              {approveTooltip}
              {!consentGranted && (
                <>
                  {" "}
                  <Link
                    to="/dashboard/settings"
                    data-testid="proposal-enable-ai-link"
                    className="underline underline-offset-2"
                  >
                    Enable AI drafts in Settings
                  </Link>
                </>
              )}
            </TooltipContent>
          )}
        </Tooltip>
      </div>
    </div>
  );
}

// E3 — the row's status header.
//   • drafted (no draftError, has draftedAt) → "Drafted Xm ago"
//   • abstain (draftError set)               → structured banner
//   • pending (no draftError, no draftedAt)  → "Drafter pending"
function DraftStateLine({ proposal }: { proposal: DocUpdateProposal }) {
  if (proposal.draftError) {
    return (
      <div
        data-testid="proposal-abstain-banner"
        data-abstain-reason={proposal.draftError}
        className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-2xs text-muted-foreground leading-relaxed"
      >
        <span className="inline-flex items-center gap-1 font-medium text-foreground">
          <Lock className="h-2.5 w-2.5" />
          Drafter abstained
        </span>
        <span className="ml-1">— {DRAFT_ABSTAIN_COPY[proposal.draftError]}</span>
      </div>
    );
  }
  if (proposal.draftedAt) {
    return (
      <div
        data-testid="proposal-drafted-line"
        className="text-2xs text-muted-foreground inline-flex items-center gap-1"
      >
        <Sparkles className="h-2.5 w-2.5" />
        Drafted {formatRelativeMinutes(proposal.draftedAt)}
      </div>
    );
  }
  return (
    <div data-testid="proposal-drafter-pending" className="text-2xs text-muted-foreground italic">
      Drafter pending…
    </div>
  );
}

const APPLY_ERROR_COPY: Record<NonNullable<DocUpdateProposal["applyError"]>, string> = {
  "target-deleted":
    "The Confluence page was deleted before AntAtlas could write the draft.",
  "version-conflict":
    "Someone else edited the page while we were applying. Retry to re-fetch the latest version.",
  "auth-failed": "Confluence authentication failed. Reconnect Confluence in Settings.",
  "rate-limited":
    "Confluence rate-limited the write. Retry in a few minutes.",
  "stuck-applying-reaped":
    "The write got stuck. We've reset the proposal so you can retry.",
};

// F2 — apply-state UI. Mounts under the draft-state line so a single row
// can show: drafted → applying spinner → applied (with deep link) or
// applied → error (with retry).
function ApplyStateLine({
  proposal,
  onRetry,
}: {
  proposal: DocUpdateProposal;
  onRetry: () => void;
}) {
  if (proposal.applyError) {
    return (
      <div
        data-testid="proposal-apply-error"
        data-apply-error={proposal.applyError}
        className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-2xs leading-relaxed"
      >
        <div className="font-medium text-foreground">Apply failed</div>
        <div className="mt-0.5 text-muted-foreground">{APPLY_ERROR_COPY[proposal.applyError]}</div>
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            data-testid="proposal-retry"
            onClick={onRetry}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-2xs font-medium text-foreground hover:bg-muted"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (proposal.status === "applying") {
    return (
      <div
        data-testid="proposal-applying"
        className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-2 py-0.5 text-2xs font-medium text-warning-foreground"
      >
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        Applying to Confluence…
      </div>
    );
  }
  if (proposal.status === "applied") {
    return (
      <div
        data-testid="proposal-applied"
        className="rounded-md bg-success/10 px-2 py-1 text-2xs leading-relaxed"
      >
        <div className="font-medium text-success-foreground inline-flex items-center gap-1">
          <Sparkles className="h-2.5 w-2.5" />
          Applied as a Confluence draft
        </div>
        {proposal.confluenceDraftLink && (
          <a
            data-testid="proposal-applied-link"
            href={proposal.confluenceDraftLink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 inline-block text-muted-foreground hover:text-foreground underline underline-offset-2"
          >
            Open draft in Confluence →
          </a>
        )}
      </div>
    );
  }
  if (proposal.status === "superseded") {
    return (
      <div
        data-testid="proposal-superseded"
        className="rounded-md bg-muted/30 px-2 py-1 text-2xs text-muted-foreground"
      >
        Superseded by a newer proposal.
      </div>
    );
  }
  return null;
}

// Minute/hour/day relative formatter. Diverges from DetailPanel's
// `formatRelative` only in sub-day precision — necessary for the
// "Drafted 5m ago" UX.
function formatRelativeMinutes(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
