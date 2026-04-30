import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  flexRender,
  createColumnHelper,
  type FilterFn,
  type SortingState,
} from "@tanstack/react-table";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { ArrowUpDown, ArrowUp, ArrowDown, Search, Pencil, ListFilter, X, Check, Minus, ChevronDown, BookOpen } from "lucide-react";
import type { FreshnessItem } from "@/data/types";
import { summarizeImpact, commitTypeColor, computePriority, PRIORITY_CONFIG } from "@/lib/freshness";
import { type ReviewState, REVIEW_STATE_DISPLAY } from "@/lib/reviewState";

const columnHelper = createColumnHelper<FreshnessItem>();

const STATUS_DOT_STYLE = {
  red: "bg-destructive shadow-[0_0_6px_hsl(var(--destructive)/0.4)]",
  yellow: "bg-warning",
  green: "bg-success",
  no_doc: "bg-muted-foreground/30",
  draft: "bg-accent shadow-[0_0_6px_hsl(var(--accent)/0.4)]",
} as const;

const freshnessGlobalFilterFn: FilterFn<FreshnessItem> = (row, _columnId, filterValue) => {
  const q = String(filterValue ?? "").trim().toLowerCase();
  if (!q) return true;
  const item = row.original;
  const teamText = (item.ownerTeams ?? []).join(" ").toLowerCase();
  const blob = [item.pageTitle, item.space, item.repo, teamText].join(" ").toLowerCase();
  return blob.includes(q);
};

const DRIFT_RANGES = [
  { label: "> 7 days", value: 7 },
  { label: "> 14 days", value: 14 },
  { label: "> 30 days", value: 30 },
  { label: "> 60 days", value: 60 },
] as const;

function chipFilterLabel(filterKey: string): string {
  const kind = filterKey.split(":")[0];
  switch (kind) {
    case "space": return "Space";
    case "repo": return "Repository";
    case "teamOwner": return "Team owner";
    case "drift": return "Drift";
    case "review": return "Review";
    default: return kind;
  }
}

interface FreshnessTableMeta {
  reviewState: Record<string, ReviewState>;
  onReviewStateChange: (id: string, state: ReviewState) => void;
  onGenerate: (item: FreshnessItem) => void;
}

function nextPrimaryReviewState(current: ReviewState): ReviewState {
  return current === "needs_review" ? "reviewed" : "needs_review";
}

function ReviewActions({
  item,
  state,
  onChange,
  onGenerate,
}: {
  item: FreshnessItem;
  state: ReviewState;
  onChange: (next: ReviewState) => void;
  onGenerate: (item: FreshnessItem) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  if (item.status === "no_doc") {
    return (
      <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => onGenerate(item)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-2xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors"
        >
          <BookOpen className="h-3 w-3" />
          Generate doc
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      <button
        onClick={() => onChange(nextPrimaryReviewState(state))}
        title={state === "needs_review" ? "Mark as reviewed" : "Restore to needs review"}
        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
      >
        {state === "needs_review" && (
          <span className="h-3 w-3 rounded-full border border-border transition-colors" />
        )}
        {state === "reviewed" && <Check className="h-3 w-3 text-success" />}
        {state === "dismissed" && <Minus className="h-3 w-3 text-muted-foreground/50" />}
      </button>

      <div className="relative" ref={menuRef}>
        <button
          onClick={() => setMenuOpen((v) => !v)}
          title="Set review state"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors opacity-0 group-hover/row:opacity-100"
        >
          <ChevronDown className="h-3 w-3" />
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-full mt-1 z-50 w-[170px] rounded-lg border border-border bg-card shadow-lg py-1 animate-fade-in">
            {(["needs_review", "reviewed", "dismissed"] as const).map((opt) => {
              const isActive = opt === state;
              return (
                <button
                  key={opt}
                  onClick={() => { onChange(opt); setMenuOpen(false); }}
                  className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
                    isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  }`}
                >
                  <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isActive ? "border-accent bg-accent text-accent-foreground" : "border-border"
                  }`}>
                    {isActive && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                  </span>
                  <span className="flex-1 text-left">{REVIEW_STATE_DISPLAY[opt]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {item.confluenceUrl && (
        <div className={`flex items-center transition-opacity duration-150 ${
          item.isAiGenerated ? "" : "opacity-0 group-hover/row:opacity-100"
        }`}>
          <a
            href={item.confluenceUrl.replace("/pages/", "/pages/edit-v2/")}
            target="_blank"
            rel="noopener noreferrer"
            title={item.isAiGenerated ? "Open generated draft in Confluence" : "Edit doc"}
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
              item.isAiGenerated
                ? "text-accent hover:bg-accent/10"
                : "text-muted-foreground hover:bg-accent/10 hover:text-accent"
            }`}
          >
            <Pencil className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  );
}

// ── Popover filter ──────────────────────────────────────────────────

interface FilterOption {
  value: string;
  count: number;
}

interface PopoverFilterProps {
  options: FilterOption[];
  selected: Set<string>;
  onToggle: (value: string) => void;
  onClear: () => void;
  onClose: () => void;
  searchable?: boolean;
  align?: "left" | "right";
}

function PopoverFilter({ options, selected, onToggle, onClear, onClose, searchable = false, align = "left" }: PopoverFilterProps) {
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchable) inputRef.current?.focus();
  }, [searchable]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  const filtered = query
    ? options.filter((o) => o.value.toLowerCase().includes(query.toLowerCase()))
    : options;

  return (
    <div
      ref={ref}
      className={`absolute top-full mt-1.5 z-40 min-w-[220px] max-w-[280px] rounded-lg border border-border bg-card shadow-lg animate-fade-in ${
        align === "right" ? "right-0" : "left-0"
      }`}
    >
      {searchable && (
        <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
          <Search className="h-3 w-3 text-muted-foreground/50 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search…"
            className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 focus:outline-none"
          />
        </div>
      )}

      <div className="max-h-[200px] overflow-y-auto py-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-2xs text-muted-foreground">No results</div>
        ) : (
          filtered.map((opt) => {
            const isActive = selected.has(opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => onToggle(opt.value)}
                className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
                  isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors ${
                  isActive
                    ? "border-accent bg-accent text-accent-foreground"
                    : "border-border"
                }`}>
                  {isActive && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                </span>
                <span className="flex-1 text-left truncate">{opt.value}</span>
                <span className="tabular-nums text-2xs text-muted-foreground/60">{opt.count}</span>
              </button>
            );
          })
        )}
      </div>

      {selected.size > 0 && (
        <div className="border-t border-border px-2.5 py-1.5">
          <button
            onClick={onClear}
            className="text-2xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Clear selection
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main table ───────────────────────────────────────────────────────

interface FreshnessTableProps {
  data: FreshnessItem[];
  onRowClick: (item: FreshnessItem) => void;
  reviewState: Record<string, ReviewState>;
  onReviewStateChange: (id: string, state: ReviewState) => void;
  onGenerate: (item: FreshnessItem) => void;
  hasNextPage?: boolean;
  fetchNextPage?: () => void;
  isFetchingNextPage?: boolean;
}

export default function FreshnessTable({
  data,
  onRowClick,
  reviewState,
  onReviewStateChange,
  onGenerate,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
}: FreshnessTableProps) {
  const [sorting, setSorting] = useState<SortingState>([{ id: "status", desc: true }]);
  const [globalFilter, setGlobalFilter] = useState("");

  const [selectedSpaces, setSelectedSpaces] = useState<Set<string>>(new Set());
  const [selectedRepos, setSelectedRepos] = useState<Set<string>>(new Set());
  const [selectedTeamOwners, setSelectedTeamOwners] = useState<Set<string>>(new Set());
  const [driftMin, setDriftMin] = useState<number | null>(null);
  const [selectedReviewFilter, setSelectedReviewFilter] = useState<ReviewState | null>("needs_review");

  const [focusedRowIndex, setFocusedRowIndex] = useState<number | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const [openFilter, setOpenFilter] = useState<string | null>(null);

  const toggleSet = useCallback((set: Set<string>, value: string): Set<string> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value); else next.add(value);
    return next;
  }, []);

  // Compute facet counts from the unfiltered data
  const spaceFacets = useMemo<FilterOption[]>(() => {
    const map = new Map<string, number>();
    data.forEach((d) => map.set(d.space, (map.get(d.space) || 0) + 1));
    return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value));
  }, [data]);

  const repoFacets = useMemo<FilterOption[]>(() => {
    const map = new Map<string, number>();
    data.forEach((d) => {
      const name = d.repo.split("/").pop()!;
      map.set(name, (map.get(name) || 0) + 1);
    });
    return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value));
  }, [data]);

  const teamOwnerFacets = useMemo<FilterOption[]>(() => {
    const map = new Map<string, number>();
    data.forEach((d) => {
      (d.ownerTeams ?? []).forEach((team) => map.set(team, (map.get(team) || 0) + 1));
    });
    return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
  }, [data]);

  const reviewFacets = useMemo(() => {
    const map = new Map<ReviewState, number>();
    data.forEach((d) => {
      const state = reviewState[d.id] ?? "needs_review";
      map.set(state, (map.get(state) || 0) + 1);
    });
    return map;
  }, [data, reviewState]);

  // TODO(sprint-2-server-filter): filter/sort run over loaded pages only —
  // large datasets need server-side filter/sort so a match on page 47 doesn't
  // wait for the user to scroll there.
  const filteredData = useMemo(() => {
    let result = data;
    if (selectedSpaces.size > 0) result = result.filter((d) => selectedSpaces.has(d.space));
    if (selectedRepos.size > 0) result = result.filter((d) => selectedRepos.has(d.repo.split("/").pop()!));
    if (selectedTeamOwners.size > 0) {
      result = result.filter((d) => (d.ownerTeams ?? []).some((t) => selectedTeamOwners.has(t)));
    }
    if (driftMin !== null) result = result.filter((d) => d.staleDays > driftMin);
    if (selectedReviewFilter !== null) result = result.filter((d) => (reviewState[d.id] ?? "needs_review") === selectedReviewFilter);
    return result;
  }, [data, selectedSpaces, selectedRepos, selectedTeamOwners, driftMin, selectedReviewFilter, reviewState]);

  const activeFilters: { key: string; label: string; onRemove: () => void }[] = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    selectedSpaces.forEach((s) => chips.push({
      key: `space:${s}`, label: s,
      onRemove: () => setSelectedSpaces((prev) => { const n = new Set(prev); n.delete(s); return n; }),
    }));
    selectedRepos.forEach((r) => chips.push({
      key: `repo:${r}`, label: r,
      onRemove: () => setSelectedRepos((prev) => { const n = new Set(prev); n.delete(r); return n; }),
    }));
    selectedTeamOwners.forEach((t) => chips.push({
      key: `teamOwner:${t}`, label: t,
      onRemove: () => setSelectedTeamOwners((prev) => { const n = new Set(prev); n.delete(t); return n; }),
    }));
    if (driftMin !== null) {
      const label = DRIFT_RANGES.find((r) => r.value === driftMin)?.label || `>${driftMin}d`;
      chips.push({ key: "drift", label, onRemove: () => setDriftMin(null) });
    }
    if (selectedReviewFilter !== null) {
      chips.push({
        key: `review:${selectedReviewFilter}`,
        label: REVIEW_STATE_DISPLAY[selectedReviewFilter],
        onRemove: () => setSelectedReviewFilter(null),
      });
    }
    return chips;
  }, [selectedSpaces, selectedRepos, selectedTeamOwners, driftMin, selectedReviewFilter]);

  const clearAllFilters = () => {
    setSelectedSpaces(new Set());
    setSelectedRepos(new Set());
    setSelectedTeamOwners(new Set());
    setDriftMin(null);
    setSelectedReviewFilter(null);
    setGlobalFilter("");
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("status", {
        header: "Priority",
        cell: (info) => {
          const status = info.getValue();

          if (status === "no_doc") {
            return (
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${STATUS_DOT_STYLE.no_doc}`} />
                <span className="text-xs text-muted-foreground">No doc</span>
              </span>
            );
          }

          if (status === "draft") {
            return (
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${STATUS_DOT_STYLE.draft}`} />
                <span className="text-xs font-medium text-accent">Draft</span>
              </span>
            );
          }

          const { level } = computePriority(info.row.original);

          if (status === "green") {
            return (
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${STATUS_DOT_STYLE.green}`} />
                <span className="text-xs text-muted-foreground">Fresh</span>
              </span>
            );
          }

          const config = PRIORITY_CONFIG[level];
          return (
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT_STYLE[status]}`} />
              <span className={`text-xs font-medium ${config.className}`}>{config.label}</span>
            </span>
          );
        },
        sortingFn: (a, b) =>
          computePriority(a.original).score - computePriority(b.original).score,
        size: 100,
      }),
      columnHelper.accessor("pageTitle", {
        header: "Page",
        cell: (info) => {
          const row = info.row.original;
          // Suppress on fresh rows — the chip already says "fresh", so the
          // accompanying API reason ("Fresh — within window") is just noise.
          const showReason = !!row.reason && row.status !== "green";
          const display =
            row.reason && row.reason.length > 80
              ? `${row.reason.slice(0, 79)}…`
              : row.reason;
          return (
            <div className="min-w-0">
              <span
                className="font-medium text-foreground truncate block max-w-[280px]"
                title={info.getValue()}
              >
                {info.getValue()}
              </span>
              {showReason && (
                <span
                  className="text-xs text-muted-foreground truncate block max-w-[280px]"
                  title={row.reason!}
                >
                  {display}
                </span>
              )}
            </div>
          );
        },
        size: 280,
      }),
      columnHelper.accessor("space", {
        header: "Space",
        cell: (info) => (
          <span className="text-xs text-text-secondary bg-surface-subtle rounded px-1.5 py-0.5">{info.getValue()}</span>
        ),
        size: 100,
      }),
      columnHelper.accessor("repo", {
        header: "Repository",
        cell: (info) => (
          <span className="text-xs font-mono text-muted-foreground">{info.getValue().split("/").pop()}</span>
        ),
        size: 100,
      }),
      columnHelper.display({
        id: "teamOwner",
        header: "Team owner",
        sortingFn: (a, b) => {
          const label = (row: FreshnessItem) =>
            [...(row.ownerTeams ?? [])].sort((x, y) => x.localeCompare(y)).join(", ");
          return label(a.original).localeCompare(label(b.original));
        },
        cell: (info) => {
          const teams = [...(info.row.original.ownerTeams ?? [])].sort((x, y) => x.localeCompare(y));
          const status = info.row.original.codeownersStatus;
          if (teams.length > 0) {
            const text = teams.join(", ");
            return (
              <span className="text-xs text-text-secondary truncate block max-w-[200px]" title={text}>
                {text}
              </span>
            );
          }
          if (status === "no_match") {
            return (
              <span
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                title="CODEOWNERS exists but covers no linked code path for this doc"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/30" aria-hidden="true" />
                No owner match
              </span>
            );
          }
          return (
            <span
              className="text-xs text-muted-foreground"
              title="No CODEOWNERS file in this repo"
            >
              —
            </span>
          );
        },
        size: 160,
      }),
      columnHelper.accessor("staleDays", {
        header: "Drift",
        cell: (info) => {
          const days = info.getValue();
          if (days === 0) return <span className="text-xs text-muted-foreground">—</span>;
          return (
            <span className={`text-xs tabular-nums font-medium ${
              days > 30
                ? "text-accent"
                : days > 7
                  ? "text-warning-foreground"
                  : "text-muted-foreground"
            }`}>
              {days}d
            </span>
          );
        },
        size: 60,
      }),
      columnHelper.display({
        id: "impact",
        header: "Impact",
        sortingFn: (a, b) => {
          const aFiles = new Set(a.original.commits.flatMap((c) => c.filesChanged)).size;
          const bFiles = new Set(b.original.commits.flatMap((c) => c.filesChanged)).size;
          return aFiles - bFiles;
        },
        cell: (info) => {
          const impact = summarizeImpact(info.row.original.commits);
          if (impact.types.length === 0) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          const parts = impact.types.slice(0, 2);
          const extra = impact.types.length - 2;
          return (
            <span className="text-xs whitespace-nowrap">
              {parts.map(({ type, count }, i) => (
                <span key={type}>
                  {i > 0 && <span className="text-muted-foreground/40">, </span>}
                  <span className={`font-medium ${commitTypeColor(type)}`}>
                    {count > 1 ? `${count} ${type}` : type}
                  </span>
                </span>
              ))}
              {extra > 0 && <span className="text-muted-foreground/40"> +{extra}</span>}
              <span className="text-muted-foreground/40"> · </span>
              <span className="tabular-nums text-muted-foreground">
                {impact.fileCount} {impact.fileCount === 1 ? "file" : "files"}
              </span>
            </span>
          );
        },
        size: 150,
      }),
      columnHelper.accessor("lastDocUpdate", {
        header: "Doc updated",
        cell: (info) => <span className="text-xs text-muted-foreground tabular-nums">{formatRelative(info.getValue())}</span>,
        size: 100,
      }),
      columnHelper.display({
        id: "actions",
        header: "",
        cell: (info) => {
          const item = info.row.original;
          const meta = info.table.options.meta as FreshnessTableMeta;
          const state = meta.reviewState[item.id] ?? "needs_review";

          return (
            <ReviewActions
              item={item}
              state={state}
              onChange={(next) => meta.onReviewStateChange(item.id, next)}
              onGenerate={meta.onGenerate}
            />
          );
        },
        size: 80,
      }),
    ],
    []
  );

  const tableMeta = useMemo<FreshnessTableMeta>(() => ({
    reviewState,
    onReviewStateChange,
    onGenerate,
  }), [reviewState, onReviewStateChange, onGenerate]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    globalFilterFn: freshnessGlobalFilterFn,
    meta: tableMeta,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;

  // Window-scroll virtualization. The page itself scrolls, so the virtualizer
  // reads window scrollY/innerHeight and offsets virtual items by `scrollMargin`
  // (the table's offset from page top). Without scrollMargin, the first row
  // would render at y=0 and overlap the page header during scroll.
  // estimateSize is the *initial* guess; real heights are measured via
  // virtualizer.measureElement on each rendered row, so the layout adapts
  // automatically as rows grow taller (e.g. when Story 1.5 adds an inline
  // "reason" subtitle under the page title).
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 36,
    overscan: 5,
    scrollMargin: tbodyRef.current?.offsetTop ?? 0,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start - virtualizer.options.scrollMargin : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? totalSize - (virtualItems[virtualItems.length - 1].end - virtualizer.options.scrollMargin)
      : 0;

  const filterDefs = [
    { id: "space", label: "Space", count: selectedSpaces.size },
    { id: "repo", label: "Repository", count: selectedRepos.size },
    { id: "teamOwner", label: "Team owner", count: selectedTeamOwners.size },
    { id: "drift", label: "Drift", count: driftMin !== null ? 1 : 0 },
    { id: "review", label: "Triage", count: selectedReviewFilter !== null ? 1 : 0 },
  ];

  // ── Keyboard navigation ───────────────────────────────────────────

  const focusedRowIndexRef = useRef<number | null>(null);
  focusedRowIndexRef.current = focusedRowIndex;
  const tableRowsRef = useRef(table.getRowModel().rows);
  tableRowsRef.current = table.getRowModel().rows;
  const openFilterRef = useRef(openFilter);
  openFilterRef.current = openFilter;

  useEffect(() => { setFocusedRowIndex(null); }, [filteredData, globalFilter]);

  useEffect(() => {
    if (focusedRowIndex === null) return;
    virtualizer.scrollToIndex(focusedRowIndex, { align: "auto" });
  }, [focusedRowIndex, virtualizer]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !fetchNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const isTyping = active?.tagName === "INPUT" || active?.tagName === "TEXTAREA";

      if (isTyping) {
        if (e.key === "Escape") {
          (active as HTMLElement).blur();
          e.preventDefault();
        }
        return;
      }

      if (openFilterRef.current !== null) return;

      const rows = tableRowsRef.current;
      if (rows.length === 0) return;

      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          setFocusedRowIndex((prev) => (prev === null ? 0 : Math.min(prev + 1, rows.length - 1)));
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          setFocusedRowIndex((prev) => (prev === null ? 0 : Math.max(prev - 1, 0)));
          break;
        case "Enter": {
          const idx = focusedRowIndexRef.current;
          if (idx !== null && rows[idx]) {
            e.preventDefault();
            onRowClick(rows[idx].original);
          }
          break;
        }
        case "/":
          e.preventDefault();
          searchInputRef.current?.focus();
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onRowClick]);

  return (
    <div className="surface-card overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-2 border-b border-border px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
        <Search className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
        <input
          ref={searchInputRef}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder="Search pages, spaces, repos, teams…"
          className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 focus:outline-none min-w-[120px]"
        />
        {globalFilter ? (
          <button onClick={() => setGlobalFilter("")} className="text-2xs text-muted-foreground hover:text-foreground transition-colors">
            Clear
          </button>
        ) : !searchFocused ? (
          <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-2xs font-mono text-muted-foreground/40 leading-none">/</kbd>
        ) : null}
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-1.5 border-b border-border px-3 bg-surface-subtle/30" style={{ paddingBlock: 'var(--density-nav-py)' }}>
        <ListFilter className="h-3 w-3 text-muted-foreground/50 shrink-0 mr-0.5" />

        {filterDefs.map((fd) => (
          <div key={fd.id} className="relative">
            <button
              onClick={() => setOpenFilter(openFilter === fd.id ? null : fd.id)}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-2xs font-medium transition-all ${
                fd.count > 0
                  ? "bg-accent/10 text-accent border border-accent/20"
                  : openFilter === fd.id
                  ? "bg-muted text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent"
              }`}
            >
              {fd.label}
              {fd.count > 0 && (
                <span className="flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-accent-foreground px-1">
                  {fd.count}
                </span>
              )}
            </button>

            {openFilter === fd.id && fd.id === "space" && (
              <PopoverFilter
                options={spaceFacets}
                selected={selectedSpaces}
                onToggle={(v) => setSelectedSpaces((prev) => toggleSet(prev, v))}
                onClear={() => setSelectedSpaces(new Set())}
                onClose={() => setOpenFilter(null)}
                searchable={spaceFacets.length > 8}
              />
            )}
            {openFilter === fd.id && fd.id === "repo" && (
              <PopoverFilter
                options={repoFacets}
                selected={selectedRepos}
                onToggle={(v) => setSelectedRepos((prev) => toggleSet(prev, v))}
                onClear={() => setSelectedRepos(new Set())}
                onClose={() => setOpenFilter(null)}
                searchable={repoFacets.length > 8}
              />
            )}
            {openFilter === fd.id && fd.id === "teamOwner" && (
              <PopoverFilter
                options={teamOwnerFacets}
                selected={selectedTeamOwners}
                onToggle={(v) => setSelectedTeamOwners((prev) => toggleSet(prev, v))}
                onClear={() => setSelectedTeamOwners(new Set())}
                onClose={() => setOpenFilter(null)}
                searchable={teamOwnerFacets.length > 8}
              />
            )}
            {openFilter === fd.id && fd.id === "drift" && (
              <DriftPopover
                value={driftMin}
                onChange={(v) => setDriftMin(v)}
                onClose={() => setOpenFilter(null)}
              />
            )}
            {openFilter === fd.id && fd.id === "review" && (
              <ReviewPopover
                value={selectedReviewFilter}
                onChange={(v) => setSelectedReviewFilter(v)}
                onClose={() => setOpenFilter(null)}
                counts={reviewFacets}
              />
            )}
          </div>
        ))}

        {activeFilters.length > 0 && (
          <>
            <div className="h-3.5 w-px bg-border mx-0.5" />
            <button
              onClick={clearAllFilters}
              className="text-2xs text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap"
            >
              Clear all
            </button>
          </>
        )}

        <div className="ml-auto text-2xs text-muted-foreground tabular-nums">
          {activeFilters.length > 0 ? (
            <span>
              <strong className="text-foreground font-medium">{table.getRowModel().rows.length}</strong>
              <span className="mx-0.5">/</span>
              {data.length}
            </span>
          ) : (
            <span>{data.length} pages</span>
          )}
        </div>
      </div>

      {/* Active filter chips */}
      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-3 border-b border-border" style={{ paddingBlock: 'var(--density-nav-py)' }}>
          {activeFilters.map((f) => (
            <span
              key={f.key}
              className="inline-flex items-center gap-1 rounded-md bg-accent/8 border border-accent/15 px-1.5 py-0.5 text-2xs text-accent"
            >
              <span className="text-muted-foreground/60">{chipFilterLabel(f.key)}:</span>
              <span className="font-medium">{f.label}</span>
              <button
                onClick={f.onRemove}
                className="ml-0.5 rounded hover:bg-accent/15 transition-colors"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border bg-surface-subtle">
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      className="px-3 py-1.5 text-left font-semibold text-text-secondary uppercase tracking-wider cursor-pointer hover:text-foreground select-none transition-colors"
                      onClick={header.column.getToggleSortingHandler()}
                      style={{ width: header.getSize() }}
                    >
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {header.column.getCanSort() && (
                          sorted === "asc" ? <ArrowUp className="h-3 w-3 text-primary" /> :
                          sorted === "desc" ? <ArrowDown className="h-3 w-3 text-primary" /> :
                          <ArrowUpDown className="h-2.5 w-2.5 opacity-40" />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody ref={tbodyRef}>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-16 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Search className="h-5 w-5 text-muted-foreground/30" />
                    <span className="text-xs text-muted-foreground">No pages match your filters</span>
                    <button
                      onClick={clearAllFilters}
                      className="text-2xs text-accent hover:underline"
                    >
                      Clear all filters
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              <>
                {paddingTop > 0 && (
                  <tr aria-hidden="true" style={{ height: paddingTop }}>
                    <td colSpan={columns.length} style={{ padding: 0, border: 0 }} />
                  </tr>
                )}
                {virtualItems.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  const isResolved = (reviewState[row.original.id] ?? "needs_review") !== "needs_review";
                  const isFocused = focusedRowIndex === virtualRow.index;
                  return (
                    <tr
                      key={row.id}
                      data-index={virtualRow.index}
                      ref={virtualizer.measureElement}
                      onClick={() => { setFocusedRowIndex(virtualRow.index); onRowClick(row.original); }}
                      className={`group/row border-b border-border last:border-0 cursor-pointer transition-all duration-150 relative focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset${isResolved ? " opacity-50" : ""}${isFocused ? " bg-accent/5 ring-1 ring-inset ring-accent/25" : " hover:bg-muted/50"}`}
                      tabIndex={0}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: paddingBottom }}>
                    <td colSpan={columns.length} style={{ padding: 0, border: 0 }} />
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
      {/* Infinite-scroll sentinel — observed by IntersectionObserver below.
          Sits outside the table so virtualization doesn't unmount it; sits
          inside the surface-card so it scrolls with the list. */}
      <div ref={sentinelRef} aria-hidden="true" data-testid="freshness-sentinel" />
      {isFetchingNextPage && (
        <div
          className="px-3 py-2 text-2xs text-muted-foreground"
          aria-live="polite"
          data-testid="freshness-loading-more"
        >
          Loading more…
        </div>
      )}
    </div>
  );
}

// ── Drift popover ────────────────────────────────────────────────────

function DriftPopover({ value, onChange, onClose }: { value: number | null; onChange: (v: number | null) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="absolute top-full mt-1.5 left-0 z-40 w-[160px] rounded-lg border border-border bg-card shadow-lg animate-fade-in py-1">
      <button
        onClick={() => { onChange(null); onClose(); }}
        className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
          value === null ? "text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
        }`}
      >
        <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
          value === null ? "border-accent bg-accent text-accent-foreground" : "border-border"
        }`}>
          {value === null && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
        </span>
        Any drift
      </button>
      {DRIFT_RANGES.map((r) => {
        const isActive = value === r.value;
        return (
          <button
            key={r.value}
            onClick={() => { onChange(r.value); onClose(); }}
            className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
              isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isActive ? "border-accent bg-accent text-accent-foreground" : "border-border"
            }`}>
              {isActive && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
            </span>
            {r.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Review popover ──────────────────────────────────────────────────

const REVIEW_FILTER_OPTIONS: (ReviewState | null)[] = [null, "needs_review", "reviewed", "dismissed"];

function ReviewPopover({
  value,
  onChange,
  onClose,
  counts,
}: {
  value: ReviewState | null;
  onChange: (v: ReviewState | null) => void;
  onClose: () => void;
  counts: Map<ReviewState, number>;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="absolute top-full mt-1.5 left-0 z-40 w-[180px] rounded-lg border border-border bg-card shadow-lg animate-fade-in py-1">
      {REVIEW_FILTER_OPTIONS.map((opt) => {
        const isActive = value === opt;
        const label = opt === null ? "All" : REVIEW_STATE_DISPLAY[opt];
        const count = opt === null ? undefined : counts.get(opt) ?? 0;

        return (
          <button
            key={opt ?? "all"}
            onClick={() => { onChange(opt); onClose(); }}
            className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
              isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isActive ? "border-accent bg-accent text-accent-foreground" : "border-border"
            }`}>
              {isActive && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
            </span>
            <span className="flex-1 text-left">{label}</span>
            {count !== undefined && (
              <span className="tabular-nums text-2xs text-muted-foreground/60">{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────

function formatRelative(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
