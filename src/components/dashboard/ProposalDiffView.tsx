import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Lock } from "lucide-react";
import { storageFormatDiff, type DiffBlock } from "@/lib/storageFormatDiff";
import { buildSegments } from "@/lib/proposalDiffSegments";
import { DRAFT_ABSTAIN_COPY } from "@/lib/draftAbstainCopy";
import { useRetryProposalDraft } from "@/hooks/useProposals";
import type { DocUpdateProposal } from "@/data/types";

// E2 — side-by-side rendered diff of current Confluence body vs the
// drafter's proposed body.
//
// The HTML we render here goes through `sanitizeAllowList` (in
// storageFormatDiff) so unknown tags (incl. `<ac:*>` Confluence macros)
// have their angle brackets stripped while their inner text is preserved.
// Attributes are dropped wholesale — no class/id/href/onclick survives.
// Result: anything we feed into `dangerouslySetInnerHTML` below is
// already an allow-listed subset of HTML.
//
// Long docs collapse runs of unchanged blocks into clickable expanders so
// reviewers see the actual changes immediately without scrolling. A sticky
// header counts the change clusters and offers prev/next jump arrows.

export interface ProposalDiffViewProps {
  currentBody: string | null;
  draftBody: string | null;
  signalCount?: number;
  currentBodyError?: string | null;
  // L1 — true when the drafter rewrote a macro-bearing page because the
  // doc has `allowMacroStrip=true`. Rendered as a warning banner above
  // the diff so the reviewer can sanity-check the implications.
  draftStrippedMacros?: boolean;
  // Win #26 — surface specific abstain / pending state when draftBody
  // is null. Without these, the empty state was a useless generic
  // "no draft available" message regardless of root cause.
  proposalId?: string;
  draftError?: NonNullable<DocUpdateProposal["draftError"]> | null;
  draftedAt?: string | null;
  createdAt?: string;
}

export function ProposalDiffView({
  currentBody,
  draftBody,
  signalCount,
  currentBodyError,
  draftStrippedMacros = false,
  proposalId,
  draftError,
  draftedAt,
  createdAt,
}: ProposalDiffViewProps) {
  const retry = useRetryProposalDraft();
  const blocks: DiffBlock[] = useMemo(() => {
    if (!currentBody || !draftBody) return [];
    return storageFormatDiff(currentBody, draftBody);
  }, [currentBody, draftBody]);

  const segments = useMemo(() => buildSegments(blocks), [blocks]);

  // Map segment-array index → cluster index (only counting `changed`
  // segments). Used by the sticky header to address the Nth cluster.
  const changedSegmentIndices = useMemo(() => {
    const out: number[] = [];
    segments.forEach((s, i) => {
      if (s.kind === "changed") out.push(i);
    });
    return out;
  }, [segments]);
  const clusterCount = changedSegmentIndices.length;

  const clusterRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [expandedGaps, setExpandedGaps] = useState<Set<number>>(() => new Set());
  const [currentCluster, setCurrentCluster] = useState(0);

  // Reset transient state when the underlying diff changes (e.g. user
  // opened a different proposal). Without this, the prev/next counter
  // would point at the prior proposal's cluster indices.
  useEffect(() => {
    setExpandedGaps(new Set());
    setCurrentCluster(0);
  }, [blocks]);

  const jumpToCluster = (idx: number) => {
    if (clusterCount === 0) return;
    const clamped = Math.max(0, Math.min(clusterCount - 1, idx));
    setCurrentCluster(clamped);
    const el = clusterRefs.current[clamped];
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const toggleGap = (segIdx: number) => {
    setExpandedGaps((prev) => {
      const next = new Set(prev);
      if (next.has(segIdx)) next.delete(segIdx);
      else next.add(segIdx);
      return next;
    });
  };

  // Win #26 — when no draftBody exists, distinguish the three causes so
  // the reviewer sees the actual reason (abstain vs still-running vs
  // edge-case). Was previously a single useless catch-all message.
  if (!draftBody) {
    // 1) Abstain — show specific reason + Retry button (Win #25 endpoint).
    if (draftError !== null && draftError !== undefined) {
      return (
        <div
          data-testid="proposal-diff-abstain"
          data-abstain-reason={draftError}
          className="rounded-md border border-border bg-muted/30 p-4 text-xs text-muted-foreground"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Lock className="h-3 w-3" />
                Drafter abstained
              </span>
              <div className="mt-1">{DRAFT_ABSTAIN_COPY[draftError]}</div>
            </div>
            {proposalId !== undefined && (
              <button
                type="button"
                data-testid="proposal-diff-retry"
                onClick={() => retry.mutate({ id: proposalId })}
                disabled={retry.isPending}
                className="flex-shrink-0 rounded border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
              >
                {retry.isPending ? "Retrying…" : "Retry"}
              </button>
            )}
          </div>
        </div>
      );
    }
    // 2) Still drafting — show spinner + elapsed counter.
    if (draftedAt === null && createdAt) {
      const elapsedSec = Math.max(
        0,
        Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000),
      );
      return (
        <div
          data-testid="proposal-diff-pending"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 p-4 text-xs text-muted-foreground"
        >
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Generating suggested update · {elapsedSec}s</span>
        </div>
      );
    }
    // 3) Edge case — draftedAt set but body missing (DB inconsistency).
    return (
      <div className="rounded-md border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
        <div className="font-medium text-foreground">No draft body</div>
        <div className="mt-1">
          The proposal is marked drafted but the body is missing. Hit
          Retry on the proposal row to regenerate.
        </div>
      </div>
    );
  }

  if (!currentBody) {
    return (
      <div className="rounded-md border border-border bg-muted/30 p-4 text-xs">
        <div className="font-medium text-foreground">
          Couldn't fetch the current page body
        </div>
        <div className="mt-1 text-muted-foreground">
          {currentBodyError === "confluence-not-connected"
            ? "Reconnect Confluence in Settings to load the current page."
            : currentBodyError === "provider-unsupported-for-current-body-fetch"
              ? "This doc source isn't a Confluence page — the diff view only supports Confluence today."
              : "Couldn't load the current page from Confluence. Try refreshing."}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {draftStrippedMacros && (
        <div
          data-testid="proposal-macro-strip-warning"
          className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-foreground"
        >
          <div className="font-medium">Drafter rewrote a macro-bearing page.</div>
          <div className="mt-0.5 text-warning-foreground/80">
            Publishing this draft will remove any Confluence macros
            (info panels, JIRA includes, status pills, etc.) that were
            on the source page. The diff below shows the rewritten body
            without those macros. Sanity-check before approving.
          </div>
        </div>
      )}
      {clusterCount > 0 && (
        <div
          data-testid="proposal-diff-nav"
          className="sticky top-0 z-20 flex items-center justify-between gap-3 rounded-md border border-border bg-background/95 px-3 py-2 shadow-sm backdrop-blur"
        >
          <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            {clusterCount} {clusterCount === 1 ? "change" : "changes"}
          </div>
          <div className="flex items-center gap-1 text-2xs text-muted-foreground">
            <button
              type="button"
              onClick={() => jumpToCluster(currentCluster - 1)}
              disabled={currentCluster === 0}
              className="rounded p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label="Previous change"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[2.5rem] text-center tabular-nums">
              {currentCluster + 1} / {clusterCount}
            </span>
            <button
              type="button"
              onClick={() => jumpToCluster(currentCluster + 1)}
              disabled={currentCluster === clusterCount - 1}
              className="rounded p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label="Next change"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <div className="overflow-hidden rounded-md border border-border">
        <div className="grid grid-cols-2 divide-x divide-border bg-muted/30 px-3 py-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
          <div>Before (current page)</div>
          <div>After (drafted)</div>
        </div>
        <div className="divide-y divide-border">
          {blocks.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">
              No changes detected.
            </div>
          ) : (
            segments.map((segment, segIdx) => {
              if (segment.kind === "changed") {
                const clusterIdx = changedSegmentIndices.indexOf(segIdx);
                return (
                  <div
                    key={`seg-${segIdx}`}
                    ref={(el) => {
                      clusterRefs.current[clusterIdx] = el;
                    }}
                    className="divide-y divide-border"
                    data-testid={`proposal-diff-cluster-${clusterIdx}`}
                  >
                    {segment.blocks.map((block, i) => (
                      <DiffRow key={`b-${segIdx}-${i}`} block={block} />
                    ))}
                  </div>
                );
              }
              const expanded = expandedGaps.has(segIdx);
              const count = segment.blocks.length;
              return (
                <div key={`seg-${segIdx}`}>
                  <button
                    type="button"
                    onClick={() => toggleGap(segIdx)}
                    aria-expanded={expanded}
                    data-testid={`proposal-diff-gap-${segIdx}`}
                    className="flex w-full items-center justify-center gap-2 bg-muted/40 px-3 py-1.5 text-2xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                  >
                    {expanded ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                    <span>
                      {expanded ? "Hide" : "Show"} {count} unchanged block
                      {count === 1 ? "" : "s"}
                    </span>
                  </button>
                  {expanded && (
                    <div className="divide-y divide-border">
                      {segment.blocks.map((block, i) => (
                        <DiffRow key={`g-${segIdx}-${i}`} block={block} />
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="text-2xs text-muted-foreground">
        AI-drafted{typeof signalCount === "number" ? ` from ${signalCount} signal${signalCount === 1 ? "" : "s"}` : ""}{" "}
        · review before publishing
      </div>
    </div>
  );
}

function DiffRow({ block }: { block: DiffBlock }) {
  const tone =
    block.kind === "added"
      ? "bg-emerald-500/10"
      : block.kind === "removed"
        ? "bg-rose-500/10"
        : block.kind === "modified"
          ? "bg-amber-500/10"
          : "";

  return (
    <div className={`grid grid-cols-2 divide-x divide-border text-xs ${tone}`}>
      <div className="px-3 py-2">
        {block.beforeHtml === null ? (
          <span className="text-muted-foreground italic">—</span>
        ) : (
          <div
            className="prose prose-sm dark:prose-invert max-w-none break-words"
            dangerouslySetInnerHTML={{ __html: block.beforeHtml }}
          />
        )}
      </div>
      <div className="px-3 py-2">
        {block.afterHtml === null ? (
          <span className="text-muted-foreground italic">—</span>
        ) : (
          <div
            className="prose prose-sm dark:prose-invert max-w-none break-words"
            dangerouslySetInnerHTML={{ __html: block.afterHtml }}
          />
        )}
      </div>
    </div>
  );
}
