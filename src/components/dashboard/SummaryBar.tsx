interface SummaryBarProps {
  counts: { green: number; yellow: number; red: number };
  activeFilter: string | null;
  onFilter: (status: string | null) => void;
}

const items = [
  { key: "green", label: "Fresh", color: "bg-success/10 text-success border-success/20" },
  { key: "yellow", label: "Warning", color: "bg-warning/10 text-warning-foreground border-warning/30" },
  { key: "red", label: "Stale", color: "bg-destructive/10 text-destructive border-destructive/20" },
] as const;

export default function SummaryBar({ counts, activeFilter, onFilter }: SummaryBarProps) {
  return (
    <div className="flex gap-3">
      {items.map(({ key, label, color }) => (
        <button
          key={key}
          onClick={() => onFilter(activeFilter === key ? null : key)}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-sm font-medium transition-all active:scale-[0.98] ${
            activeFilter === key
              ? `${color} ring-2 ring-offset-1 ring-ring/20`
              : activeFilter
              ? "border-border bg-card text-muted-foreground"
              : `${color}`
          }`}
        >
          <span className="text-lg font-semibold tabular-nums">{counts[key]}</span>
          <span className="text-xs uppercase tracking-wider">{label}</span>
        </button>
      ))}
    </div>
  );
}
