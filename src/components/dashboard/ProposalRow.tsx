import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Lock, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProposalDiffView } from "@/components/dashboard/ProposalDiffView";
import { useApproveProposal, useProposalDetail, useRetryProposalDraft } from "@/hooks/useProposals";
import { useMarkPageUpdated } from "@/hooks/useFreshness";
import { useLlmFeatures } from "@/hooks/useLlmFeatures";
import { useMe } from "@/hooks/useMe";
import { useToast } from "@/hooks/use-toast";
import { DISMISS_CATEGORIES, type DismissCategory, type DocUpdateProposal } from "@/data/types";
import { DRAFT_ABSTAIN_COPY, DRAFT_ABSTAIN_CHIP_COPY } from "@/lib/draftAbstainCopy";
import type { MatchStatus } from "@/data/types";

// E3 — ProposalRow renders a single doc-update proposal in the
// DetailPanel's "Suggested updates" group. F3a contract: Approve is
// greyed (write-back deferred to F2 + G2 enablement). Reject is a
// structured dropdown so the eval-grading script (G1) can compute
// accept-rate without parsing free-text. View diff lazy-loads
// ProposalDetail.

// Shared abstain copy lives in lib so both row + diff surfaces stay
// in lockstep when reasons change.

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
  // 2026-05-22 — Approve also fires Mark-Updated for this page so the
  // freshness chip flips to Fresh immediately instead of waiting for
  // the writeback worker's lastUpdatedAt bump (which races the next
  // sync). When the proposal isn't tied to a specific Confluence page
  // (spec-only matches, future doc sources), this stays undefined and
  // the Mark-Updated step is skipped.
  pageId?: string;
  onDismiss: (input: { reason: string; category: DismissCategory }) => void;
  // Win #29 — fired immediately after the user clicks Approve. Threaded
  // up to FreshnessPage so the sidebar can close — the user's mental
  // model is "click Approve → done with this page" and leaving the
  // panel open feels stuck.
  onApproved?: () => void;
  pending: boolean;
}

export function ProposalRow({
  proposal,
  matchStatus,
  pageId,
  onDismiss,
  onApproved,
  pending,
}: ProposalRowProps) {
  const [diffOpen, setDiffOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  // B1 — fire the detail fetch eagerly for OPEN proposals so the
  // target-state chip can render next to Approve before the user
  // expands the diff. For non-open proposals (applied / dismissed /
  // superseded / applying) there's no Approve to gate, so the fetch
  // is suppressed to save a Confluence round-trip. When the user
  // clicks "View diff" later, the same query key is reused by
  // TanStack Query — no double-fetch.
  const detail = useProposalDetail(proposal.status === "open" ? proposal.id : null);
  const llmFeatures = useLlmFeatures();
  const approve = useApproveProposal();
  // S2.4 — Viewers can't approve or dismiss (backend 403s anyway via
  // requireRole). Hide both CTAs so the UI doesn't dangle clickable
  // affordances that produce a toast on every press. Owner + Approver
  // see the full action set; an undefined membership falls back to
  // hiding (orphan-user safety — better to under-show than over-show).
  const me = useMe();
  const role = me.data?.membership?.role;
  const canActOnProposal = role === "Owner" || role === "Approver";
  const markUpdated = useMarkPageUpdated();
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

  // A4 — target-state-blocked: target Confluence page isn't `current`.
  // Approve is guaranteed to fail until the user resolves upstream
  // (publish/discard draft, restore archived/trashed page). Disable
  // here so the user can't keep retrying.
  const targetBlockedState: "draft" | "archived" | "trashed" | null =
    proposal.applyError?.startsWith("target-state-blocked:")
      ? (proposal.applyError.slice("target-state-blocked:".length) as "draft" | "archived" | "trashed")
      : null;
  const isTargetBlocked = targetBlockedState !== null;

  // B1/B2 — live `targetMeta` for the proactive chip. Sourced from
  // detail.data populated above (only fetched for open proposals).
  // Three states matter for Approve gating:
  //   • isLoading (chip shows "Checking…") → Approve disabled
  //   • resolved + blocked (archived / trashed / existing-draft)   → Approve disabled
  //   • resolved + ready                                            → no pre-gate from here
  //   • resolved + error                                            → no pre-gate (A2.b backstop)
  const targetMeta = detail.data?.targetMeta ?? null;
  const targetMetaError = detail.data?.targetMetaError ?? null;
  const targetMetaLoading = proposal.status === "open" && detail.isLoading;
  const targetMetaBlocked =
    targetMeta !== null &&
    (targetMeta.pageStatus !== "current" || targetMeta.hasExistingDraft);
  const isTargetMetaUnavailable = targetMetaLoading || targetMetaBlocked;

  const approveDisabled =
    !hasDraft ||
    !consentGranted ||
    !matchIsTrusted ||
    isApplying ||
    isApplied ||
    isSuperseded ||
    !writebackEnabled ||
    isTargetBlocked ||
    isTargetMetaUnavailable;

  const approveTooltip = !hasDraft
    ? "No draft body to apply yet."
    : !consentGranted
      ? "Turn on 'AI-drafted update suggestions' in Settings → Confluence."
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
                : isTargetBlocked
                  ? `The Confluence page is ${targetBlockedState}. Open it in Confluence and resolve, then retry.`
                  : targetMetaLoading
                    ? "Checking the target Confluence page…"
                    : targetMeta?.hasExistingDraft
                      ? "There's already a draft on this Confluence page. Open it, publish or discard, then retry."
                      : targetMeta?.pageStatus === "archived"
                        ? "The Confluence page is archived. Restore it before approving."
                        : targetMeta?.pageStatus === "trashed"
                          ? "The Confluence page is in trash. Restore it before approving."
                          : "";

  function handleApprove() {
    approve.mutate(
      { id: proposal.id },
      {
        onError: () =>
          toast({ title: "Failed to start apply", variant: "destructive" }),
      },
    );
    // 2026-05-22 — also Mark-Updated the same page so the freshness
    // chip flips to Fresh immediately. The writeback worker eventually
    // does the same lastUpdatedAt bump on success, but the user wants
    // attestation-on-click. Fire-and-forget: a Mark-Updated failure is
    // non-fatal (toast suppressed) — the worker's post-publish recompute
    // will eventually reconcile.
    if (pageId) {
      markUpdated.mutate(pageId);
    }
    // Win #29 — close the sidebar immediately so the user can move on.
    // The mutation is fire-and-forget; cache invalidations + polling
    // (Wins #19/#22/#27) reconcile the table state in the background.
    onApproved?.();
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
        <div className="flex items-center gap-1.5">
          <span className="text-2xs font-semibold uppercase tracking-wider">{stateLabel}</span>
          {/* S2.6 — "Yours" badge when the requesting user Champions
              the matched service. Tells Owners + Approvers at a glance
              which proposals are theirs to act on without filtering
              to the My queue page. */}
          {proposal.isYours && (
            <span
              data-testid="proposal-yours-badge"
              title="You're the Champion of this service — your call to approve or reject."
              className="inline-flex items-center gap-1 rounded border border-accent/30 bg-accent/10 px-1 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent"
            >
              Yours
            </span>
          )}
        </div>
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
              proposalId={proposal.id}
              draftError={proposal.draftError}
              draftedAt={proposal.draftedAt}
              createdAt={proposal.createdAt}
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
        {canActOnProposal && (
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
        )}

        {/* B2 — target-state chip inline before Approve. Shows live
            Confluence-side state so the user sees whether Approve can
            succeed before clicking. Only rendered for OPEN proposals
            with writeback enabled (otherwise the chip's signal is
            irrelevant — the existing greying already explains the
            blocker). */}
        {proposal.status === "open" && writebackEnabled && (
          <TargetStateChip
            loading={targetMetaLoading}
            meta={targetMeta}
            error={targetMetaError}
            draftError={proposal.draftError ?? null}
          />
        )}

        {/* S2.4 — Approve is Approver+ only. Viewers see a read-only
            hint instead of the disabled button to make the access
            boundary obvious. Backend re-checks via requireRole. */}
        {canActOnProposal ? (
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
                  Approve & publish to Confluence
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
        ) : (
          <span
            data-testid="proposal-viewer-hint"
            className="inline-flex items-center gap-1 text-2xs text-muted-foreground"
            title="Viewer role — ask an Owner to promote you to Approver to act on proposals."
          >
            <Lock className="h-3 w-3" /> Read-only
          </span>
        )}
      </div>
    </div>
  );
}

// E3 — the row's status header.
//   • drafted (no draftError, has draftedAt) → "Drafted Xm ago"
//   • abstain (draftError set)               → structured banner
//   • pending (no draftError, no draftedAt)  → "Drafter pending"
// Win #19 — after this many seconds with no completion, surface a Retry
// button so the user can re-enqueue a stuck drafter (Win #20). Generous
// vs measured drafter wall-times (14-90s); avoids false-alarming on slow
// but still-progressing Sonnet runs.
const DRAFT_STALLED_AFTER_SEC = 300; // 5 minutes

function DraftStateLine({ proposal }: { proposal: DocUpdateProposal }) {
  const retry = useRetryProposalDraft();
  if (proposal.draftError) {
    return (
      <div
        data-testid="proposal-abstain-banner"
        data-abstain-reason={proposal.draftError}
        className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-2xs text-muted-foreground leading-relaxed"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Lock className="h-2.5 w-2.5" />
              Drafter abstained
            </span>
            <span className="ml-1">— {DRAFT_ABSTAIN_COPY[proposal.draftError]}</span>
          </div>
          {/* Win #25 — retry after the user fixes the underlying cause
              (raise budget, enable consent, push more changes, etc.).
              The endpoint resets draft fields and re-enqueues; if the
              same gate trips again, the row lands back on this banner
              within ~5s. Safe to spam — idempotent. */}
          <button
            type="button"
            data-testid="proposal-drafter-retry"
            onClick={() => retry.mutate({ id: proposal.id })}
            disabled={retry.isPending}
            className="flex-shrink-0 rounded border border-border px-1.5 py-0.5 text-2xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            {retry.isPending ? "Retrying…" : "Retry"}
          </button>
        </div>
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
  // Win #19 — real spinner with elapsed counter. The list polls every 5s
  // via useProposals while ANY proposal is mid-draft, so this auto-flips
  // to the drafted-line above when draftedAt lands.
  const elapsedSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(proposal.createdAt).getTime()) / 1000),
  );
  const stalled = elapsedSec >= DRAFT_STALLED_AFTER_SEC;
  return (
    <div
      data-testid="proposal-drafter-loading"
      data-stalled={stalled ? "true" : "false"}
      className="inline-flex items-center gap-1.5 text-2xs text-muted-foreground"
    >
      <Loader2 className="h-3 w-3 animate-spin" />
      <span>
        {stalled ? "Draft generation appears stalled" : "Generating suggested update"} · {elapsedSec}s
      </span>
      {stalled && (
        <button
          type="button"
          data-testid="proposal-drafter-retry"
          onClick={() => retry.mutate({ id: proposal.id })}
          disabled={retry.isPending}
          className="ml-1 rounded border border-border px-1.5 py-0.5 text-2xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
        >
          {retry.isPending ? "Retrying…" : "Retry"}
        </button>
      )}
    </div>
  );
}

// Static copy for the enumerated apply-error reasons. The
// `validation-failed:${number}` family is handled separately because the
// status code suffix is open-ended (any 4xx). See applyErrorCopy() below.
const APPLY_ERROR_COPY: Partial<Record<NonNullable<DocUpdateProposal["applyError"]>, string>> = {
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

function applyErrorCopy(reason: NonNullable<DocUpdateProposal["applyError"]>): string {
  if (reason.startsWith("validation-failed:")) {
    const status = reason.slice("validation-failed:".length);
    return `Confluence rejected the draft (HTTP ${status}). The draft body is malformed — typically an unknown macro placeholder, unbalanced XHTML, or a sentinel that wasn't preserved. See details below; the draft needs to be regenerated before retrying.`;
  }
  if (reason.startsWith("target-state-blocked:")) {
    const state = reason.slice("target-state-blocked:".length);
    return state === "draft"
      ? "The Confluence page is already in draft state. Open it in Confluence, then publish or discard the existing draft before AntAtlas can write a new one."
      : state === "archived"
        ? "The Confluence page is archived. Restore it in Confluence before AntAtlas can write a draft."
        : "The Confluence page was moved to trash. Restore it from Confluence trash before retrying.";
  }
  return APPLY_ERROR_COPY[reason] ?? "Apply failed for an unknown reason.";
}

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
    // A4 — `target-state-blocked:*` requires upstream resolution in
    // Confluence before any retry can succeed. The `applyErrorDetail`
    // is a URL (not a JSON body) — render as an anchor, and HIDE the
    // Retry button entirely. The user has to act in Confluence first.
    const isTargetBlocked = proposal.applyError.startsWith("target-state-blocked:");
    return (
      <div
        data-testid="proposal-apply-error"
        data-apply-error={proposal.applyError}
        className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-2xs leading-relaxed"
      >
        <div className="font-medium text-foreground">Apply failed</div>
        <div className="mt-0.5 text-muted-foreground">{applyErrorCopy(proposal.applyError)}</div>
        {proposal.applyErrorDetail && (
          isTargetBlocked ? (
            <a
              data-testid="proposal-apply-error-link"
              href={proposal.applyErrorDetail}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 rounded border border-border bg-card/50 px-2 py-0.5 text-2xs font-medium text-foreground hover:bg-muted"
            >
              Open in Confluence ↗
            </a>
          ) : (
            <details
              data-testid="proposal-apply-error-detail"
              className="mt-1 rounded border border-border bg-card/50 px-2 py-1"
            >
              <summary className="cursor-pointer text-2xs font-medium text-foreground select-none">
                Confluence response
              </summary>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-tight text-muted-foreground">
                {proposal.applyErrorDetail}
              </pre>
            </details>
          )
        )}
        {!isTargetBlocked && (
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
        )}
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
        {/* A5/B1 — surface approver identity. B1 added Clerk display-name
            resolution in the backend; if it succeeded we render the name,
            otherwise we fall back to the raw clerkUserId so the field is
            never blank when we have data. */}
        {proposal.appliedByClerkUserId && (
          <div
            data-testid="proposal-applied-by"
            className="mt-0.5 text-muted-foreground"
            title={proposal.appliedByClerkUserId}
          >
            Approved by {proposal.appliedBy?.displayName ?? proposal.appliedByClerkUserId}
            {proposal.appliedAt && (
              <span> on {new Date(proposal.appliedAt).toLocaleDateString()}</span>
            )}
          </div>
        )}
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

// B2 — live target-state chip rendered inline before the Approve
// button. Five states map to four visual treatments (loading shares
// the "muted" treatment of the unavailable state).
//
// • loading              → grey "Checking…"
// • ready                → green "Ready to write"
// • existing-draft       → amber "Existing draft" (with link to
//                          Confluence anchor labelled "Open ↗")
// • archived / trashed   → red   "Page archived" / "Page trashed"
// • unavailable          → grey  "Live state unavailable"
//
// The chip is purely informational + redundant with the Approve
// tooltip / disabled state — the goal is to reduce wasted clicks by
// surfacing the live state at the moment of decision.
function TargetStateChip({
  loading,
  meta,
  error,
  draftError,
}: {
  loading: boolean;
  meta: NonNullable<import("@/data/types").DocUpdateProposalDetail["targetMeta"]>  | null;
  error: string | null;
  // When the drafter abstained, surface the reason in the chip rather
  // than falling through to a misleading "Ready to publish". The full
  // copy stays in the row's banner (DRAFT_ABSTAIN_COPY); the chip uses
  // the short form (DRAFT_ABSTAIN_CHIP_COPY).
  draftError: import("@/data/types").DocUpdateProposal["draftError"] | null;
}) {
  if (loading) {
    return (
      <span
        data-testid="target-state-chip"
        data-target-state="loading"
        className="inline-flex items-center gap-1 rounded-full bg-muted/50 px-2 py-0.5 text-2xs text-muted-foreground"
      >
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        Checking…
      </span>
    );
  }
  if (!meta) {
    // Null + error → fetch failed. Null + no error usually shouldn't
    // happen for an open proposal with consent + connection, but we
    // render the muted state instead of crashing.
    return (
      <span
        data-testid="target-state-chip"
        data-target-state="unavailable"
        title={error ?? undefined}
        className="inline-flex items-center gap-1 rounded-full bg-muted/50 px-2 py-0.5 text-2xs text-muted-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
        Live state unavailable
      </span>
    );
  }
  if (meta.pageStatus === "archived" || meta.pageStatus === "trashed") {
    return (
      <span
        data-testid="target-state-chip"
        data-target-state={meta.pageStatus}
        className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-2xs text-destructive-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
        Page is {meta.pageStatus}
      </span>
    );
  }
  if (meta.hasExistingDraft) {
    return (
      <span
        data-testid="target-state-chip"
        data-target-state="existing-draft"
        className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-2xs text-warning-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-warning" />
        Existing draft
      </span>
    );
  }
  // Drafter abstained — page is publishable in Confluence terms, but
  // AntAtlas has no body to send. Showing "Ready to publish" here would
  // be a lie. Render the abstain reason instead; the row banner carries
  // the full explanation (DRAFT_ABSTAIN_COPY).
  if (draftError) {
    return (
      <span
        data-testid="target-state-chip"
        data-target-state="abstained"
        data-abstain-reason={draftError}
        title={DRAFT_ABSTAIN_COPY[draftError]}
        className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-2xs text-warning-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-warning" />
        Drafter abstained — {DRAFT_ABSTAIN_CHIP_COPY[draftError]}
      </span>
    );
  }
  return (
    <span
      data-testid="target-state-chip"
      data-target-state="ready"
      className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-2xs text-success-foreground"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-success" />
      Ready to publish
    </span>
  );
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
