import { useMemo } from "react";
import { storageFormatDiff, type DiffBlock } from "@/lib/storageFormatDiff";

// E2 — side-by-side rendered diff of current Confluence body vs the
// drafter's proposed body.
//
// The HTML we render here goes through `sanitizeAllowList` (in
// storageFormatDiff) so unknown tags (incl. `<ac:*>` Confluence macros)
// have their angle brackets stripped while their inner text is preserved.
// Attributes are dropped wholesale — no class/id/href/onclick survives.
// Result: anything we feed into `dangerouslySetInnerHTML` below is
// already an allow-listed subset of HTML.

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
        <div className="grid grid-cols-2 divide-x divide-border bg-muted/30 px-3 py-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
          <div>Before (current page)</div>
          <div>After (drafted)</div>
        </div>
        <div className="divide-y divide-border">
          {blocks.map((block, idx) => (
            <DiffRow key={idx} block={block} />
          ))}
          {blocks.length === 0 && (
            <div className="px-3 py-4 text-xs text-muted-foreground">
              No changes detected.
            </div>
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
            // eslint-disable-next-line react/no-danger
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
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: block.afterHtml }}
          />
        )}
      </div>
    </div>
  );
}
