import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { storageFormatDiff, type DiffBlock } from "@/lib/storageFormatDiff";
import { buildSegments } from "@/lib/proposalDiffSegments";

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
}

export function ProposalDiffView({
  currentBody,
  draftBody,
  signalCount,
  currentBodyError,
  draftStrippedMacros = false,
}: ProposalDiffViewProps) {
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

  // Loading / abstain / fetch-error states. We render an inline banner so
  // the empty state isn't silent — every entry tells the reader exactly
  // why the diff isn't visible.
  if (!draftBody) {
    return (
      <div className="rounded-md border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
        <div className="font-medium text-foreground">No draft available</div>
        <div className="mt-1">
          The drafter hasn't produced a draft for this proposal yet, or it
          abstained (e.g. low confidence, macro-bearing page, budget exhausted).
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
      <div className="overflow-hidden rounded-md border border-border">
        {clusterCount > 0 && (
          <div
            data-testid="proposal-diff-nav"
            className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-3 py-2 backdrop-blur"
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
