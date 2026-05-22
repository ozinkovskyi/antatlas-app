import { useEffect, useState } from "react";
import { X, ExternalLink, GitCommit, User, Clock, Pencil, FolderOpen, BookOpen, ChevronDown, ChevronRight, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { FreshnessItem, CommitDetail, MatchTarget, MatchStatus } from "@/data/types";
import { ProposalRow } from "@/components/dashboard/ProposalRow";
import {
  parseCommitType,
  commitTypeColor,
  computePriority,
  PRIORITY_CONFIG,
  TYPE_SIGNIFICANCE,
  shortSha,
  type CommitType,
} from "@/lib/freshness";
import MatchEvidencePanel from "@/components/dashboard/MatchEvidencePanel";
import { FreshnessEvidenceList } from "@/components/dashboard/FreshnessEvidenceList";
import {
  useMatchEvidence,
  useApproveMatch,
  useRejectMatch,
  useDeferMatch,
  useEditMatch,
} from "@/hooks/useMatchEvidence";
import { useProposals, useDismissProposal } from "@/hooks/useProposals";
import { useFreshnessDetail, useToggleEvergreen } from "@/hooks/useFreshnessDetail";
import { useMarkPageUpdated } from "@/hooks/useFreshness";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

// ── Change type grouping ────────────────────────────────────────────

// Exported for unit tests (groupCommitsByType.test.ts).
export interface CommitGroup {
  type: CommitType;
  heading: string;
  action: string;
  commits: CommitDetail[];
}

const CHANGE_GROUP_CONFIG: Record<CommitType, { heading: string; action: string }> = {
  feat: {
    heading: "New features",
    action: "Document new capabilities, APIs, or configuration options",
  },
  fix: {
    heading: "Bug fixes",
    action: "Verify documented behavior is still accurate",
  },
  refactor: {
    heading: "Refactoring",
    action: "Check if documented patterns or APIs changed",
  },
  perf: {
    heading: "Performance",
    action: "Update any performance-related guidance",
  },
  test: {
    heading: "Tests",
    action: "Usually no documentation impact unless testing guides exist",
  },
  other: {
    heading: "Other changes",
    action: "Review to assess documentation impact",
  },
  chore: {
    heading: "Maintenance",
    action: "Usually no documentation impact",
  },
  ci: {
    heading: "CI / Build",
    action: "Usually no documentation impact",
  },
  docs: {
    heading: "Documentation",
    action: "These commits may already address the drift",
  },
};

const CALLOUT_STYLE: Record<string, { border: string; bg: string; text: string }> = {
  critical: { border: "border-destructive/15", bg: "bg-destructive/5", text: "text-destructive" },
  high: { border: "border-destructive/15", bg: "bg-destructive/5", text: "text-destructive" },
  medium: { border: "border-warning/15", bg: "bg-warning/5", text: "text-warning-foreground" },
  low: { border: "border-border", bg: "bg-surface-subtle", text: "text-muted-foreground" },
};

/**
 * Group commits by parsed commit type, then sort by significance.
 *
 * Pure function. Exported for direct unit testing — the third of three
 * call sites that consume `parseCommitType(message, commitKind)` after
 * P1.1. The component below renders the grouped output as an accordion.
 *
 * Sort order: feat → fix → refactor → perf → test → other → chore → ci → docs
 * (per TYPE_SIGNIFICANCE in lib/freshness.ts).
 */
export function groupCommitsByType(commits: CommitDetail[]): CommitGroup[] {
  const groups = new Map<CommitType, CommitDetail[]>();
  commits.forEach((c) => {
    // P1.1 — pass commitKind so the server-parsed value wins when present.
    const type = parseCommitType(c.message, c.commitKind);
    const list = groups.get(type) ?? [];
    list.push(c);
    groups.set(type, list);
  });

  return [...groups.entries()]
    .map(([type, groupCommits]) => ({
      type,
      ...CHANGE_GROUP_CONFIG[type],
      commits: groupCommits,
    }))
    .sort((a, b) => (TYPE_SIGNIFICANCE[a.type] ?? 5) - (TYPE_SIGNIFICANCE[b.type] ?? 5));
}

function describeChangeTypes(groups: CommitGroup[]): string {
  const labels = groups.map((g) => g.heading.toLowerCase());
  if (labels.length === 0) return "changes";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return labels.slice(0, -1).join(", ") + ", and " + labels[labels.length - 1];
}

// ── Panel ───────────────────────────────────────────────────────────

interface DetailPanelProps {
  item: FreshnessItem;
  onClose: () => void;
  // Win #32 — fired when an Approve click is registered. The panel no
  // longer closes itself on Approve; instead it notifies the parent so
  // FreshnessPage can hold the panel open until the doc's freshness chip
  // actually flips to fresh (avoids the visible "panel disappears /
  // chip then turns green" jump). When this prop is absent, Approve does
  // nothing extra — pure decoupling.
  onApproveStarted?: () => void;
  onGenerate?: (item: FreshnessItem) => void;
}

export default function DetailPanel({ item, onClose, onApproveStarted, onGenerate }: DetailPanelProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const uniqueFiles = new Set(item.commits.flatMap((c) => c.filesChanged)).size;
  const { level } = computePriority(item);
  // P1.4d — fetch event-driven freshness evidence for this page so we can
  // render the "this is stale because…" bullet list. Hook is gated by pageId
  // so no fetch fires for items missing it.
  const { data: freshnessDetail, isLoading: evidenceLoading } = useFreshnessDetail(item.pageId);
  const groups = groupCommitsByType(item.commits);
  const callout = CALLOUT_STYLE[level] ?? CALLOUT_STYLE.low;
  // M1 — explicit "Mark as updated" attestation. Bumps the page's
  // lastUpdatedAt + triggers a targeted freshness recompute so the
  // dashboard reflects "Fresh" without waiting for a webhook (which
  // isn't auto-subscribed today) or a manual full refresh.
  const markUpdated = useMarkPageUpdated();
  const { toast } = useToast();
  // M1.b — optimistic hide. The freshness query refetches after the
  // mutation succeeds, but `selectedItem` in the parent FreshnessPage is
  // a frozen snapshot, so a server-side flip to "green" never reaches
  // `item.status` here. Flag locally so the button vanishes the
  // instant the mutation resolves rather than waiting for an unrelated
  // re-open of the panel.
  const [justMarkedUpdated, setJustMarkedUpdated] = useState(false);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute inset-0 bg-foreground/5 backdrop-blur-[2px]"
          onClick={onClose}
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 350 }}
          className="relative w-full max-w-[480px] bg-card border-l border-border overflow-y-auto"
          style={{ boxShadow: "var(--card-shadow-hover)" }}
        >
          {/* Header */}
          <div className="sticky top-0 z-10 border-b border-border bg-card px-4" style={{ paddingBlock: 'var(--density-card-py)' }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground leading-snug truncate">{item.pageTitle}</h2>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-2xs text-text-secondary bg-surface-subtle rounded px-1.5 py-0.5">{item.space}</span>
                  <span className="text-2xs font-mono text-muted-foreground">{item.repo}</span>
                </div>
              </div>
              <button
                onClick={onClose}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="px-4 space-y-4" style={{ paddingBlock: 'var(--density-card-py)' }}>
            {/* Why flagged / no doc notice */}
            {item.status === "no_doc" ? (
              <div className="rounded-lg border border-border bg-surface-subtle px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
                <div className="flex items-center gap-2 mb-1">
                  <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-xs font-semibold text-foreground">No documentation</span>
                </div>
                <p className="text-2xs text-text-secondary leading-relaxed">
                  This service has no Confluence page yet. Generate a draft to get started.
                </p>
              </div>
            ) : item.staleDays > 0 ? (
              <div className={`rounded-lg border ${callout.border} ${callout.bg} px-3`} style={{ paddingBlock: 'var(--density-card-py)' }}>
                <div className="flex items-center gap-2 mb-1">
                  <Clock className={`h-3.5 w-3.5 ${callout.text}`} />
                  <span className={`text-xs font-semibold ${callout.text}`}>
                    {PRIORITY_CONFIG[level].label} — {item.staleDays} days behind code
                  </span>
                </div>
                <p className="text-2xs text-text-secondary leading-relaxed">
                  Code in <span className="font-mono font-medium text-foreground">{item.repo}</span> changed
                  with {describeChangeTypes(groups)}.
                  {item.commits.length > 0 && (
                    <> {item.commits.length} commit{item.commits.length > 1 ? "s" : ""} affected {uniqueFiles} file{uniqueFiles !== 1 ? "s" : ""}</>
                  )}
                  {" "}since {formatDate(item.lastDocUpdate)}.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-success/15 bg-success/5 px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
                <span className="text-xs font-medium text-success">Documentation is up to date.</span>
              </div>
            )}

            {/* Quick stats — only for documented items */}
            {item.status !== "no_doc" && (
              <div className="grid grid-cols-3 gap-2">
                <StatBlock label="Drift" value={item.staleDays === 0 ? "—" : `${item.staleDays}d`} />
                <StatBlock label="Commits" value={`${item.commits.length}`} />
                <StatBlock label="Files" value={`${uniqueFiles}`} />
              </div>
            )}

            {/* P3.A.2 — Evergreen toggle. Only shown for documented pages
                with a backing DocSource (the per-doc opt-out is keyed on
                docSourceId). */}
            {item.status !== "no_doc" && freshnessDetail?.docSourceId && (
              <EvergreenToggleSection
                docSourceId={freshnessDetail.docSourceId}
                evergreen={freshnessDetail.evergreen}
              />
            )}

            {/* P1.4d — Evidence list (events + breaking spec signals). Each
                row references a deterministic record in the engine's event
                log so reviewers can audit "this is stale because…". The
                section hides entirely when there's no data (query error /
                missing pageId); the legitimately-empty case is rendered
                with contextualized copy by FreshnessEvidenceList itself. */}
            {item.status !== "no_doc" && (evidenceLoading || freshnessDetail?.evidence) && (
              <section>
                <h3 className="text-2xs font-semibold uppercase tracking-wider text-text-secondary mb-2">
                  Evidence
                </h3>
                {evidenceLoading ? (
                  <p className="text-sm text-muted-foreground italic">Loading evidence…</p>
                ) : (
                  <FreshnessEvidenceList
                    events={freshnessDetail!.evidence.events}
                    signals={freshnessDetail!.evidence.signals}
                    truncated={freshnessDetail!.evidence.truncated}
                    matchId={item.matchId}
                    matchStatus={item.matchStatus}
                    matchConfidence={item.matchConfidence}
                  />
                )}
              </section>
            )}

            {/* Actions */}
            {item.status === "no_doc" ? (
              <button
                onClick={() => onGenerate?.(item)}
                disabled={!item.serviceNodeId}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground hover:opacity-90 transition-opacity disabled:opacity-40"
                style={{ paddingBlock: 'var(--density-nav-py)' }}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Generate doc
              </button>
            ) : item.confluenceUrl ? (
              <div className="flex gap-2">
                <a
                  href={item.confluenceUrl.replace("/pages/", "/pages/edit-v2/")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground hover:brightness-110 transition-all"
                  style={{ paddingBlock: 'var(--density-nav-py)' }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Update doc
                </a>
                {/* M1 — Mark as updated. Use after publishing an edit in
                    Confluence to flip the row to Fresh without waiting
                    for a webhook (not auto-subscribed) or a manual full
                    Refresh.
                    M1.b — render only when:
                      (a) pageId is set (newly-ingested rows lack it), AND
                      (b) the row is NOT already Fresh (`status !== "green"`),
                      AND
                      (c) the user hasn't just clicked the button in this
                          panel session (`!justMarkedUpdated`). */}
                {item.pageId && item.status !== "green" && !justMarkedUpdated && (
                  <button
                    type="button"
                    data-testid="detail-mark-updated"
                    disabled={markUpdated.isPending}
                    onClick={() => {
                      markUpdated.mutate(item.pageId!, {
                        onSuccess: () => {
                          setJustMarkedUpdated(true);
                          toast({
                            title: "Marked as updated",
                            description: "Freshness will reflect Fresh once the recompute lands.",
                          });
                        },
                        onError: (err: unknown) => {
                          const message = (err as { message?: string })?.message ?? "Unknown error";
                          toast({ title: "Couldn't mark as updated", description: message, variant: "destructive" });
                        },
                      });
                    }}
                    title="Mark this doc as up-to-date. Bumps lastUpdatedAt and recomputes freshness. The next Confluence ingest may overwrite this if no real edit was made."
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ paddingBlock: 'var(--density-nav-py)' }}
                  >
                    {markUpdated.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Mark updated
                  </button>
                )}
                <a
                  href={item.confluenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  style={{ paddingBlock: 'var(--density-nav-py)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  View
                </a>
              </div>
            ) : null}

            {/* Why is this linked? — match evidence panel */}
            {item.matchId && <MatchEvidenceSection matchId={item.matchId} />}

            {/* Suggested updates — open DocUpdateProposals for this match */}
            {item.matchId && (
              <ProposalsSection
                matchId={item.matchId}
                matchStatus={item.matchStatus}
                matchConfidence={item.matchConfidence}
                pageId={item.pageId}
                onApproved={onApproveStarted}
              />
            )}

            {/* Grouped changes */}
            {groups.length > 0 && (
              <div className="space-y-4">
                <h3 className="text-2xs font-medium text-text-secondary uppercase tracking-wider">
                  What to review
                </h3>

                {groups.map((group) => (
                  <div key={group.type}>
                    {/* Group header */}
                    <div className="mb-2">
                      <span className={`text-xs font-semibold ${commitTypeColor(group.type)}`}>
                        {group.heading}
                      </span>
                      <span className="text-muted-foreground/50 text-xs"> · </span>
                      <span className="text-2xs text-muted-foreground">
                        {group.commits.length} commit{group.commits.length > 1 ? "s" : ""}
                      </span>
                      <p className="text-2xs text-muted-foreground/70 mt-0.5 italic">
                        {group.action}
                      </p>
                    </div>

                    {/* Commits */}
                    <div className="space-y-2">
                      {group.commits.map((commit) => (
                        <div
                          key={commit.sha}
                          className="rounded-lg border border-border px-3 transition-shadow duration-150 hover:shadow-sm"
                          style={{ paddingBlock: 'var(--density-card-py)' }}
                        >
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <a
                              href={commit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-medium text-foreground hover:text-accent transition-colors leading-snug"
                            >
                              {commit.message}
                            </a>
                            <a
                              href={commit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={commit.sha}
                              className="shrink-0 flex items-center gap-1 rounded bg-surface-subtle px-1.5 py-0.5 text-2xs font-mono text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <GitCommit className="h-2.5 w-2.5" />
                              {shortSha(commit.sha)}
                            </a>
                          </div>

                          <div className="flex items-center gap-3 text-2xs text-muted-foreground mb-2">
                            <span className="flex items-center gap-1">
                              <User className="h-2.5 w-2.5" />
                              {commit.author}
                            </span>
                            <span>{formatRelative(commit.date)}</span>
                          </div>

                          <div className="flex items-start gap-1.5">
                            <FolderOpen className="h-2.5 w-2.5 text-muted-foreground/50 mt-0.5 shrink-0" />
                            <div className="space-y-px">
                              {commit.filesChanged.map((file) => (
                                <div key={file} className="text-2xs font-mono text-muted-foreground leading-relaxed">
                                  {file}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

// ── Match evidence section ───────────────────────────────────────────

function MatchEvidenceSection({ matchId }: { matchId: string }) {
  const [open, setOpen] = useState(false);
  // Lazy-fetch: don't query until the user expands the section.
  const { data, isLoading, error } = useMatchEvidence(open ? matchId : null);
  const approve = useApproveMatch();
  const reject = useRejectMatch();
  const defer = useDeferMatch();
  const edit = useEditMatch();
  const pending = approve.isPending || reject.isPending || defer.isPending || edit.isPending;

  return (
    <div className="rounded-lg border border-border" data-testid="match-evidence-section">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="match-evidence-toggle"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted/30 transition-colors"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        Why is this linked?
      </button>
      {open && (
        <div className="border-t border-border px-3 py-3">
          {isLoading && (
            <div className="flex items-center gap-2 text-2xs text-muted-foreground" data-testid="match-evidence-loading">
              <Loader2 className="h-3 w-3 animate-spin" /> Loading evidence…
            </div>
          )}
          {error && (
            <p className="text-2xs text-destructive" data-testid="match-evidence-error">
              Failed to load evidence.
            </p>
          )}
          {data && (
            <MatchEvidencePanel
              evidence={data}
              pending={pending}
              onApprove={(id) => approve.mutate({ matchId: id })}
              onReject={(id) => reject.mutate({ matchId: id, reason: "rejected from freshness panel" })}
              onDefer={(id) => defer.mutate({ matchId: id })}
              onEdit={(id, target: Pick<MatchTarget, "kind" | "id">) =>
                edit.mutate({ matchId: id, target, reason: "edited from freshness panel" })
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

// ── Proposals section ────────────────────────────────────────────────

// E3 — ProposalsSection now passes matchStatus + matchConfidence to each row
// so ProposalRow can gate its Approve button on whether the underlying
// match is freshness-eligible. ProposalRow itself moved to its own file
// under components/dashboard/ProposalRow.tsx for isolated testability.
function ProposalsSection({
  matchId,
  matchStatus,
  matchConfidence,
  pageId,
  onApproved,
}: {
  matchId: string;
  matchStatus?: MatchStatus | null;
  matchConfidence?: number | null;
  // 2026-05-22 — threaded through to ProposalRow so its Approve handler
  // can also fire Mark-Updated for the same page (freshness chip flips
  // to Fresh immediately on approve click).
  pageId?: string;
  // Win #32 — fires when ProposalRow's Approve button is clicked. The
  // panel no longer closes here; the parent (FreshnessPage) decides when
  // to close, waiting until the doc's freshness chip flips to fresh.
  onApproved?: () => void;
}) {
  const { data: proposals, isLoading } = useProposals({ matchId, status: "open" });
  const dismiss = useDismissProposal();

  if (isLoading || !proposals || proposals.length === 0) return null;

  return (
    <div data-testid="proposals-section" className="space-y-2">
      <h3 className="text-2xs uppercase tracking-wider text-text-tertiary flex items-center gap-1">
        <AlertCircle className="h-2.5 w-2.5" />
        Suggested updates ({proposals.length})
      </h3>
      <div className="space-y-2">
        {proposals.map((p) => (
          <ProposalRow
            key={p.id}
            proposal={p}
            matchStatus={matchStatus ?? undefined}
            matchConfidence={matchConfidence ?? undefined}
            pageId={pageId}
            onDismiss={({ reason, category }) => dismiss.mutate({ id: p.id, reason, category })}
            onApproved={onApproved}
            pending={dismiss.isPending}
          />
        ))}
      </div>
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border px-2.5" style={{ paddingBlock: 'var(--density-nav-py)' }}>
      <div className="text-sm font-semibold text-foreground tabular-nums">{value}</div>
      <div className="text-2xs text-text-tertiary mt-0.5">{label}</div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatRelative(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return formatDate(dateStr);
}

// P3.A.2 — per-doc evergreen toggle. Optimistic local state so the switch
// flips instantly even though the resolved freshness state takes a
// computeFreshness run to update.
function EvergreenToggleSection({
  docSourceId,
  evergreen,
}: {
  docSourceId: string;
  evergreen: boolean;
}) {
  const toggle = useToggleEvergreen();
  const { toast } = useToast();
  const [localValue, setLocalValue] = useState(evergreen);

  // Re-sync from the server when the source-of-truth flips (e.g. after
  // invalidation completes); guard against clobbering an in-flight write.
  useEffect(() => {
    if (!toggle.isPending) setLocalValue(evergreen);
  }, [evergreen, toggle.isPending]);

  const handleChange = (next: boolean) => {
    setLocalValue(next);
    toggle.mutate(
      { docSourceId, evergreen: next },
      {
        onError: () => {
          setLocalValue(!next);   // roll back optimistic flip
          toast({ title: "Couldn't update evergreen flag", variant: "destructive" });
        },
      },
    );
  };

  return (
    <section className="rounded-lg border border-border bg-surface-subtle px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-1.5 mb-0.5">
            <BookOpen className="h-3 w-3 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground">Evergreen doc</span>
          </div>
          <p className="text-2xs text-text-secondary leading-relaxed">
            Skip code-side drift signals — useful for principles, architecture overviews, and aspirational docs.
            <span className="block mt-1 text-muted-foreground">
              Breaking spec changes (removed endpoint, required param) still demote the doc.
            </span>
          </p>
        </div>
        <Switch
          checked={localValue}
          disabled={toggle.isPending}
          onCheckedChange={handleChange}
          aria-label="Evergreen"
        />
      </div>
    </section>
  );
}
