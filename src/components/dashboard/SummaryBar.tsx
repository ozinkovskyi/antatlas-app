import { useMemo } from "react";

interface SummaryBarProps {
  counts: { green: number; yellow: number; red: number };
  activeFilter: string | null;
  onFilter: (status: string | null) => void;
  totalPages: number;
  totalSpaces: number;
}

const statuses = [
  { key: "red" as const, label: "Stale", dotClass: "bg-destructive" },
  { key: "yellow" as const, label: "Drifting", dotClass: "bg-warning" },
  { key: "green" as const, label: "Fresh", dotClass: "bg-success" },
];

export default function SummaryBar({ counts, activeFilter, onFilter, totalPages, totalSpaces }: SummaryBarProps) {
  const total = counts.green + counts.yellow + counts.red;
  const healthScore = useMemo(() => {
    if (total === 0) return 100;
    return Math.round(((counts.green + counts.yellow * 0.5) / total) * 100);
  }, [counts, total]);

  return (
    <div className="flex items-center gap-4">
      {/* Health score */}
      <div className="flex items-center gap-3 pr-4 border-r border-border">
        <div className="flex flex-col">
          <span className="text-2xl font-bold tabular-nums text-foreground leading-none">{healthScore}%</span>
          <span className="text-2xs text-muted-foreground mt-0.5">health score</span>
        </div>
      </div>

      {/* Status filters */}
      <div className="flex items-center gap-1.5">
        {statuses.map(({ key, label, dotClass }) => {
          const isActive = activeFilter === key;
          const isDimmed = activeFilter !== null && !isActive;

          return (
            <button
              key={key}
              onClick={() => onFilter(isActive ? null : key)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                isActive
                  ? "bg-card border border-border shadow-sm text-foreground"
                  : isDimmed
                  ? "text-muted-foreground/50 hover:text-muted-foreground"
                  : "text-foreground hover:bg-card/50"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${dotClass} ${isDimmed ? "opacity-30" : ""}`} />
              <span className="tabular-nums font-semibold">{counts[key]}</span>
              <span className="text-2xs text-muted-foreground hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Meta */}
      <div className="ml-auto flex items-center gap-3 text-2xs text-muted-foreground">
        <span><strong className="text-foreground font-medium">{totalPages}</strong> pages</span>
        <span className="text-border">·</span>
        <span><strong className="text-foreground font-medium">{totalSpaces}</strong> spaces</span>
        <span className="text-border">·</span>
        <span>Updated just now</span>
      </div>
    </div>
  );
}