import { useMemo } from "react";
import { Link } from "react-router-dom";
import { isMockFreshness } from "@/hooks/useFreshness";

interface SummaryBarProps {
  counts: { green: number; yellow: number; red: number; draft: number };
  activeFilter: string | null;
  onFilter: (status: string | null) => void;
  totalPages: number;
  totalSpaces: number;
  needsReviewCount: number;
  undocumentedCount?: number;
  // Sprint item 2 — count of "structural" coverage-gap spaces, i.e. spaces
  // surfaced by the refresh that don't yet have any trusted matches. Drives
  // the "N new space(s)" pill so the user understands why a freshly-added
  // Confluence space doesn't appear in the main table (trust gate hides
  // unmatched pages); the pill deeplinks to the Coverage gaps surface
  // pre-filtered to the structural flavour.
  newSpaceCount?: number;
}

const statuses = [
  { key: "red" as const, label: "Stale", dotClass: "bg-destructive", activeRing: "ring-destructive/20" },
  { key: "yellow" as const, label: "Drifting", dotClass: "bg-warning", activeRing: "ring-warning/20" },
  { key: "green" as const, label: "Fresh", dotClass: "bg-success", activeRing: "ring-success/20" },
  { key: "draft" as const, label: "Draft", dotClass: "bg-accent", activeRing: "ring-accent/20" },
];

export default function SummaryBar({ counts, activeFilter, onFilter, totalPages, totalSpaces, needsReviewCount, undocumentedCount = 0, newSpaceCount = 0 }: SummaryBarProps) {
  const total = counts.green + counts.yellow + counts.red;
  const healthScore = useMemo(() => {
    if (total === 0) return 100;
    return Math.round(((counts.green + counts.yellow * 0.5) / total) * 100);
  }, [counts, total]);

  return (
    <div className="surface-card px-4" style={{ paddingBlock: 'var(--density-card-py)' }}>
      <div className="flex items-center gap-4">
        {/* Health score */}
        <div className="flex items-center gap-3 pr-4 border-r border-border">
          <div className="flex flex-col">
            <span className="text-2xl font-bold tabular-nums text-primary leading-none">{healthScore}%</span>
            <span className="text-2xs text-text-tertiary mt-0.5">health score</span>
          </div>
        </div>

        {/* Status filters */}
        <div className="flex items-center gap-1.5">
          {statuses.map(({ key, label, dotClass, activeRing }) => {
            const isActive = activeFilter === key;
            const isDimmed = activeFilter !== null && !isActive;

            return (
              <button
                key={key}
                onClick={() => onFilter(isActive ? null : key)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all duration-150 ${
                  isActive
                    ? `bg-card border border-border shadow-sm text-foreground ring-2 ${activeRing}`
                    : isDimmed
                    ? "text-muted-foreground/50 hover:text-muted-foreground"
                    : "text-foreground hover:bg-surface-elevated"
                }`}
                style={{ paddingBlock: 'var(--density-nav-py)' }}
              >
                <span className={`h-2 w-2 rounded-full ${dotClass} ${isDimmed ? "opacity-30" : ""}`} />
                <span className="tabular-nums font-semibold">{counts[key]}</span>
                <span className="text-2xs text-muted-foreground hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Mock badge */}
        {isMockFreshness() && (
          <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-warning">
            Mock
          </span>
        )}

        {/* Meta */}
        <div className="ml-auto flex items-center gap-3 text-2xs text-text-tertiary">
          <span><strong className="text-foreground font-medium">{totalPages}</strong> pages</span>
          <span className="text-border">·</span>
          <span><strong className="text-foreground font-medium">{totalSpaces}</strong> spaces</span>
          <span className="text-border">·</span>
          <Link
            to="/dashboard/review?status=open"
            data-testid="needs-review-link"
            className="hover:text-foreground transition-colors"
          >
            <strong className="text-foreground font-medium">{needsReviewCount}</strong> need review
          </Link>
          {undocumentedCount > 0 && (
            <>
              <span className="text-border">·</span>
              <Link
                to="/dashboard/coverage-gaps"
                data-testid="undocumented-link"
                className="hover:text-foreground transition-colors"
              >
                <strong className="text-foreground font-medium">{undocumentedCount}</strong> coverage {undocumentedCount === 1 ? "gap" : "gaps"}
              </Link>
            </>
          )}
          {newSpaceCount > 0 && (
            <>
              <span className="text-border">·</span>
              <Link
                to="/dashboard/coverage-gaps?flavor=structural"
                data-testid="new-spaces-link"
                className="hover:text-foreground transition-colors"
              >
                <strong className="text-foreground font-medium">{newSpaceCount}</strong> new {newSpaceCount === 1 ? "space" : "spaces"}
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
