import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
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
import { ArrowUpDown, ArrowUp, ArrowDown, Search, Pencil, ListFilter, X, Check, BookOpen } from "lucide-react";
import type { FreshnessItem } from "@/data/types";
import { teamsForFreshnessItem } from "@/data/teamOwners";
import { summarizeImpact, commitTypePillClasses, CHANGE_TYPE_LABEL, computePriority, PRIORITY_CONFIG } from "@/lib/freshness";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const columnHelper = createColumnHelper<FreshnessItem>();

const STATUS_DOT_STYLE = {
  red: "bg-destructive shadow-[0_0_6px_hsl(var(--destructive)/0.4)]",
  yellow: "bg-warning",
  green: "bg-success",
  no_doc: "bg-muted-foreground/30",
  draft: "bg-accent shadow-[0_0_6px_hsl(var(--accent)/0.4)]",
  // ATL-024 — distinguishable from `no_doc` (30% opacity, lighter) so the
  // unknown row reads as "we cannot tell" rather than "no doc exists".
  unknown: "bg-muted-foreground/50",
} as const;

// ATL-024 — labels used by the badge cell and the status filter dropdown.
// `unknown` deliberately reads as a definite verdict, not a fallback —
// it means the match trust is too low for Track-B to assess freshness.
const STATUS_LABEL: Record<keyof typeof STATUS_DOT_STYLE, string> = {
  red: "Stale",
  yellow: "Drifting",
  green: "Fresh",
  no_doc: "No doc",
  draft: "Draft",
  unknown: "Unknown",
};

// ATL-025 — Compose a one-line evidence subtitle for the Page column.
// Three segments separated by `·`:
//   <file path>  ·  @<author>  ·  <signal-type | commit-kind>
//
// Deliberately omits drift days + relative date — those are their own
// columns. Repeating them re-creates the 2026-05-15 visual-competition
// failure mode that the prior subtitle was removed for. The three
// fields here are NEW information that does not appear anywhere else
// on the row, so a reviewer can scan + decide without opening the
// DetailPanel.
//
// Returns null when there is no actionable evidence — caller skips
// rendering entirely and the row falls back to title-only.
function buildEvidenceSubtitle(item: FreshnessItem): string | null {
  // Only actionable rows get a subtitle. green = no drift to explain;
  // no_doc = no underlying matched code; draft = author state, not
  // drift; unknown = the Unknown badge tooltip already carries the
  // reason and Track-B does not produce events worth surfacing here.
  if (
    item.status === "green" ||
    item.status === "no_doc" ||
    item.status === "draft" ||
    item.status === "unknown"
  ) {
    return null;
  }
  const event = item.topEvidence?.events?.[0];
  if (!event) return null;

  const segments: string[] = [];
  // File path — most recent event's first file. Fall back to repoName
  // when the event has no filesChanged (older backend deployments or
  // event-only signals where the file list wasn't persisted).
  const filePath = event.filesChanged?.[0] ?? event.repoName;
  if (filePath) segments.push(filePath);
  // Author — `@login` per FreshnessEvidenceList convention. Omit the
  // segment entirely when missing; never render a bare `@`.
  if (event.authorLogin) segments.push(`@${event.authorLogin}`);
  // Type — prefer the breaking-spec signal (strongest semantic
  // verdict), fall back to commit kind. Skip when both are absent.
  const signalType = item.topEvidence?.signals?.[0]?.changeType;
  const typeLabel = signalType ?? event.commitKind ?? null;
  if (typeLabel) segments.push(typeLabel);

  if (segments.length === 0) return null;
  return segments.join(" · ");
}

const freshnessGlobalFilterFn: FilterFn<FreshnessItem> = (row, _columnId, filterValue) => {
  const q = String(filterValue ?? "").trim().toLowerCase();
  if (!q) return true;
  const item = row.original;
  const teamText = [...teamsForFreshnessItem(item)].join(" ").toLowerCase();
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
    case "status": return "Status";
    default: return kind;
  }
}

interface FreshnessTableMeta {
  onGenerate: (item: FreshnessItem) => void;
}

function RowActions({
  item,
  onGenerate,
}: {
  item: FreshnessItem;
  onGenerate: (item: FreshnessItem) => void;
}) {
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

  if (!item.confluenceUrl) return null;

  return (
    <div
      className={`flex items-center transition-opacity duration-150 ${
        item.isAiGenerated ? "" : "opacity-0 group-hover/row:opacity-100"
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <a
            href={item.confluenceUrl.replace("/pages/", "/pages/edit-v2/")}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
              item.isAiGenerated
                ? "text-accent hover:bg-accent/10"
                : "text-muted-foreground hover:bg-accent/10 hover:text-accent"
            }`}
          >
            <Pencil className="h-3 w-3" />
          </a>
        </TooltipTrigger>
        <TooltipContent side="top">
          {item.isAiGenerated ? "Open generated draft in Confluence" : "Edit doc"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

// ── Popover filter ──────────────────────────────────────────────────

interface FilterOption {
  value: string;
  count: number;
  // ATL-024 — optional display label when the wire-value isn't
  // user-friendly. Status options pass `value: "red" | "unknown" | ...`
  // and `label: "Stale" | "Unknown" | ...`. Existing facets (space /
  // repo / team) leave it undefined and fall back to `value`.
  label?: string;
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
    ? options.filter((o) => (o.label ?? o.value).toLowerCase().includes(query.toLowerCase()))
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
                <span className="flex-1 text-left truncate">{opt.label ?? opt.value}</span>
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
  // ATL-026 — Server-reported total for the current `score` filter
  // (NOT the unfiltered corpus). When `serverTotal > data.length`, the
  // table is being silently truncated by the hardcoded pageSize and we
  // surface a "Showing X of N" banner so the reviewer knows. Optional —
  // callers that already pre-paginate (mocks, fixtures) pass nothing
  // and the banner stays hidden.
  serverTotal?: number;
  onRowClick: (item: FreshnessItem) => void;
  onGenerate: (item: FreshnessItem) => void;
}

// ATL-032 — URL param keys the table owns. Any param outside this
// list is preserved when the table writes its state (e.g., FreshnessPage's
// `matchId` deeplink stays intact across filter changes).
const URL_KEYS = ["sort", "q", "space", "repo", "team", "drift", "status"] as const;

function parseSetParam(value: string | null): Set<string> {
  if (!value) return new Set();
  return new Set(value.split(",").filter(Boolean));
}

export default function FreshnessTable({ data, serverTotal, onRowClick, onGenerate }: FreshnessTableProps) {
  const [searchParams, setSearchParams] = useSearchParams();

  // ATL-032 — Lazy initial state from URL params. The default
  // `sort=status:desc` is preserved as a fallback so a fresh URL
  // produces the same dashboard the user expects on first paint.
  const [sorting, setSorting] = useState<SortingState>(() => {
    const raw = searchParams.get("sort");
    if (!raw) return [{ id: "status", desc: true }];
    const [id, dir] = raw.split(":");
    if (!id) return [{ id: "status", desc: true }];
    return [{ id, desc: dir !== "asc" }];
  });
  const [globalFilter, setGlobalFilter] = useState(() => searchParams.get("q") ?? "");

  const [selectedSpaces, setSelectedSpaces] = useState<Set<string>>(
    () => parseSetParam(searchParams.get("space")),
  );
  const [selectedRepos, setSelectedRepos] = useState<Set<string>>(
    () => parseSetParam(searchParams.get("repo")),
  );
  const [selectedTeamOwners, setSelectedTeamOwners] = useState<Set<string>>(
    () => parseSetParam(searchParams.get("team")),
  );
  const [driftMin, setDriftMin] = useState<number | null>(() => {
    const raw = searchParams.get("drift");
    if (!raw) return null;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  });
  // ATL-024 — values are only ever inserted via statusFacets (which is
  // typed against `FreshnessItem["status"]`), so the Set<string> here is
  // bounded at the producer, not the storage. Using Set<string> keeps
  // the PopoverFilter signature compatible without per-facet generics.
  // ATL-032 — initial value from URL so a reload preserves the
  // reviewer's exact triage position.
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(
    () => parseSetParam(searchParams.get("status")),
  );

  // ATL-032 — Sync filters/sort/search to URL on every change. We
  // merge with `prev` so foreign params (e.g., `matchId` deeplink from
  // FreshnessPage) survive — only OUR keys get rewritten. `replace:
  // true` prevents triage-history spam in the browser back stack.
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const key of URL_KEYS) next.delete(key);
        if (sorting.length > 0 && sorting[0]) {
          next.set(
            "sort",
            `${sorting[0].id}:${sorting[0].desc ? "desc" : "asc"}`,
          );
        }
        if (globalFilter) next.set("q", globalFilter);
        if (selectedSpaces.size > 0) {
          next.set("space", [...selectedSpaces].sort().join(","));
        }
        if (selectedRepos.size > 0) {
          next.set("repo", [...selectedRepos].sort().join(","));
        }
        if (selectedTeamOwners.size > 0) {
          next.set("team", [...selectedTeamOwners].sort().join(","));
        }
        if (driftMin !== null) next.set("drift", String(driftMin));
        if (selectedStatuses.size > 0) {
          next.set("status", [...selectedStatuses].sort().join(","));
        }
        return next;
      },
      { replace: true },
    );
  }, [
    sorting,
    globalFilter,
    selectedSpaces,
    selectedRepos,
    selectedTeamOwners,
    driftMin,
    selectedStatuses,
    setSearchParams,
  ]);

  const [focusedRowIndex, setFocusedRowIndex] = useState<number | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);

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
      teamsForFreshnessItem(d).forEach((team) => map.set(team, (map.get(team) || 0) + 1));
    });
    return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
  }, [data]);

  // ATL-024 — status facets. Empty buckets are dropped so the dropdown
  // doesn't surface options that would filter to nothing. Ordering
  // mirrors the severity hierarchy expected by the eye: Unknown first
  // because it's the new differentiator, then severity descending.
  const statusFacets = useMemo<FilterOption[]>(() => {
    const map = new Map<FreshnessItem["status"], number>();
    data.forEach((d) => map.set(d.status, (map.get(d.status) || 0) + 1));
    const order: FreshnessItem["status"][] = ["unknown", "red", "yellow", "green", "draft", "no_doc"];
    return order
      .filter((s) => (map.get(s) ?? 0) > 0)
      .map((s) => ({ value: s, label: STATUS_LABEL[s], count: map.get(s)! }));
  }, [data]);

  const filteredData = useMemo(() => {
    let result = data;
    if (selectedSpaces.size > 0) result = result.filter((d) => selectedSpaces.has(d.space));
    if (selectedRepos.size > 0) result = result.filter((d) => selectedRepos.has(d.repo.split("/").pop()!));
    if (selectedTeamOwners.size > 0) {
      result = result.filter((d) => {
        const teams = teamsForFreshnessItem(d);
        return [...selectedTeamOwners].some((t) => teams.has(t));
      });
    }
    if (driftMin !== null) result = result.filter((d) => d.staleDays > driftMin);
    if (selectedStatuses.size > 0) result = result.filter((d) => selectedStatuses.has(d.status));
    return result;
  }, [data, selectedSpaces, selectedRepos, selectedTeamOwners, driftMin, selectedStatuses]);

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
    // ATL-024 — status chips. Each selected status renders as its own
    // chip (consistent with how space/repo/teamOwner work) so the user
    // can remove one without losing the others.
    selectedStatuses.forEach((s) => chips.push({
      key: `status:${s}`, label: STATUS_LABEL[s],
      onRemove: () => setSelectedStatuses((prev) => { const n = new Set(prev); n.delete(s); return n; }),
    }));
    return chips;
  }, [selectedSpaces, selectedRepos, selectedTeamOwners, driftMin, selectedStatuses]);

  const clearAllFilters = () => {
    setSelectedSpaces(new Set());
    setSelectedRepos(new Set());
    setSelectedTeamOwners(new Set());
    setDriftMin(null);
    setSelectedStatuses(new Set());
    setGlobalFilter("");
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("status", {
        header: "Priority",
        cell: (info) => {
          const status = info.getValue();
          const item = info.row.original;

          // 2026-05-15 — removed the "Drifting since today" / "Stale
          // since today" subtitle. The Drift column already surfaces
          // the meaningful number (gap between docLastUpdatedAt and
          // codeLastChangedAt). The transitionedAt-derived subtitle
          // was about WHEN the state-machine flipped (often "today"
          // right after a refresh), which conflicts with the drift
          // count in the next column and confuses the row. The
          // underlying `transitionedAt` field stays in the API + type
          // for other surfaces; we just don't render it here.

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

          // ATL-024 — `unknown` is rendered when DocFreshnessState.state
          // is "unknown" (untrusted match: needs_review / unmapped). We
          // explicitly do NOT fall through to the score-derived buckets
          // below: doing so would let a trust-suppressed row claim "Fresh"
          // off the calendar gap alone, which is the Staff-Eng "6/10"
          // failure mode in ref_freshness_workflow.
          if (status === "unknown") {
            return (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${STATUS_DOT_STYLE.unknown}`} />
                    <span className="text-xs italic text-muted-foreground">Unknown</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  {item.stateReason ?? "Match needs review — freshness not assessed."}
                </TooltipContent>
              </Tooltip>
            );
          }

          const { level } = computePriority(item);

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
        // 2026-05-15 — the S4.5 trigger-summary subtitle was removed
        // from this cell. It duplicated information already visible in
        // DetailPanel's commits list, competed visually with the page
        // title, and added a third "since-when" axis to a row that
        // already has Drift + Doc Updated columns. The backend still
        // computes `triggerSummary` (cheap) and the field stays on
        // FreshnessItem in case a future hover-card or audit-export
        // surface wants it.
        //
        // ATL-025 (2026-06-07) — re-introduced a subtitle but with
        // strict discipline against the 2026-05-15 failure mode:
        // omits drift days + relative date (those duplicate Drift +
        // Doc Updated columns); surfaces file path + author + signal
        // type — three fields not visible anywhere else on the row.
        // Skipped entirely for green / no_doc / draft / unknown so
        // title-only stays the default for non-actionable rows.
        cell: (info) => {
          const item = info.row.original;
          const subtitle = buildEvidenceSubtitle(item);
          return (
            <div className="block max-w-[280px]">
              <span className="font-medium text-foreground truncate block" title={info.getValue()}>
                {info.getValue()}
              </span>
              {subtitle !== null && (
                <span
                  className="text-2xs text-muted-foreground truncate block"
                  title={subtitle}
                  data-testid="freshness-evidence-subtitle"
                >
                  {subtitle}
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
            [...teamsForFreshnessItem(row)].sort((x, y) => x.localeCompare(y)).join(", ");
          return label(a.original).localeCompare(label(b.original));
        },
        cell: (info) => {
          const teams = [...teamsForFreshnessItem(info.row.original)].sort((x, y) => x.localeCompare(y));
          if (teams.length === 0) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          const text = teams.join(", ");
          return (
            <span className="text-xs text-text-secondary truncate block max-w-[200px]" title={text}>
              {text}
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
      // M1 — converted from `display` to `accessor` so sorting actually
      // works. TanStack Table ignores `enableSorting: true` on display
      // columns; only accessor columns participate in sort. The accessor
      // returns the deduped file count, which is also the sort key.
      columnHelper.accessor(
        (row) => new Set(row.commits.flatMap((c) => c.filesChanged)).size,
        {
          id: "impact",
          header: "Impact",
          enableSorting: true,
        cell: (info) => {
          const impact = summarizeImpact(info.row.original.commits);
          if (impact.types.length === 0) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          const parts = impact.types.slice(0, 2);
          const extra = impact.types.length - 2;
          return (
            <div className="flex items-center gap-1 text-xs whitespace-nowrap">
              {parts.map(({ type, count }) => (
                <span
                  key={type}
                  data-testid={`impact-pill-${type}`}
                  title={CHANGE_TYPE_LABEL[type]}
                  aria-label={`${CHANGE_TYPE_LABEL[type]}${count > 1 ? `, ${count} commits` : ""}`}
                  className={`inline-flex items-center rounded border px-1.5 py-0.5 text-2xs font-semibold tracking-wide ${commitTypePillClasses(type)}`}
                >
                  {type}
                  {count > 1 && <span className="ml-0.5 opacity-70">×{count}</span>}
                </span>
              ))}
              {extra > 0 && (
                <span
                  className="text-muted-foreground/40"
                  title={impact.types.slice(2).map((t) => t.type).join(", ")}
                  data-testid="impact-overflow"
                >
                  +{extra}
                </span>
              )}
              <span className="text-muted-foreground/40">·</span>
              <span className="tabular-nums text-muted-foreground">
                {impact.fileCount} {impact.fileCount === 1 ? "file" : "files"}
              </span>
              {impact.isLowImpact && (
                <span
                  className="ml-1 italic text-muted-foreground/60"
                  data-testid="impact-low-badge"
                  title="All commits are low-impact kinds (docs / chore / refactor / ci / test). The freshness algorithm has downweighted this row by 0.5×."
                >
                  (low impact)
                </span>
              )}
            </div>
          );
        },
        size: 220,
      }),
      columnHelper.accessor("lastDocUpdate", {
        header: () => <span className="whitespace-nowrap">Doc updated</span>,
        cell: (info) => <span className="text-xs text-muted-foreground tabular-nums">{formatRelative(info.getValue())}</span>,
        size: 120,
      }),
      columnHelper.display({
        id: "actions",
        header: "",
        cell: (info) => {
          const item = info.row.original;
          const meta = info.table.options.meta as FreshnessTableMeta;
          return <RowActions item={item} onGenerate={meta.onGenerate} />;
        },
        size: 80,
      }),
    ],
    []
  );

  const tableMeta = useMemo<FreshnessTableMeta>(() => ({
    onGenerate,
  }), [onGenerate]);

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

  const filterDefs = [
    { id: "space", label: "Space", count: selectedSpaces.size },
    { id: "repo", label: "Repository", count: selectedRepos.size },
    { id: "teamOwner", label: "Team owner", count: selectedTeamOwners.size },
    { id: "drift", label: "Drift", count: driftMin !== null ? 1 : 0 },
    // ATL-024 — Status filter (includes Unknown). Only appears in the
    // dropdown when at least one row in the dataset has a matching
    // status — statusFacets filters out empty buckets.
    { id: "status", label: "Status", count: selectedStatuses.size },
  ];

  // ── Keyboard navigation ───────────────────────────────────────────

  const focusedRowIndexRef = useRef<number | null>(null);
  focusedRowIndexRef.current = focusedRowIndex;
  const tableRowsRef = useRef(table.getRowModel().rows);
  tableRowsRef.current = table.getRowModel().rows;
  const openFilterRef = useRef(openFilter);
  openFilterRef.current = openFilter;
  // ATL-030 — Outer surface ref. The j/k keyboard handler attaches to
  // THIS element instead of `document`, so it cannot steal events from
  // a sibling page mounted in the same SPA. As a side effect, the table
  // also needs to be focusable on mount so the user can press j/k
  // without clicking a row first.
  const surfaceRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setFocusedRowIndex(null); }, [filteredData, globalFilter]);

  useEffect(() => {
    if (focusedRowIndex === null) return;
    const el = tbodyRef.current?.children[focusedRowIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [focusedRowIndex]);

  // ATL-030 — Grab focus on mount IF nothing else has it. Skips when
  // an input was already focused (mid-interaction render) so we don't
  // steal focus from the user. Once focused, the element-scoped
  // keydown listener below sees j/k events.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) {
      surfaceRef.current?.focus({ preventScroll: true });
    }
  }, []);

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

    // ATL-030 — Element-scoped listener. Events bubble up FROM
    // descendants of surfaceRef; events from a sibling page (different
    // SPA route mounted at the same time) never reach this handler.
    const node = surfaceRef.current;
    if (!node) return;
    node.addEventListener("keydown", handleKeyDown);
    return () => node.removeEventListener("keydown", handleKeyDown);
  }, [onRowClick]);

  return (
    <div
      ref={surfaceRef}
      tabIndex={-1}
      data-testid="freshness-table-surface"
      className="surface-card overflow-hidden outline-none"
    >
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
            {openFilter === fd.id && fd.id === "status" && (
              <PopoverFilter
                options={statusFacets}
                selected={selectedStatuses}
                onToggle={(v) => setSelectedStatuses((prev) => toggleSet(prev, v))}
                onClear={() => setSelectedStatuses(new Set())}
                onClose={() => setOpenFilter(null)}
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

        <div className="ml-auto flex items-center gap-2 text-2xs text-muted-foreground tabular-nums">
          {activeFilters.length > 0 ? (
            <span>
              <strong className="text-foreground font-medium">{table.getRowModel().rows.length}</strong>
              <span className="mx-0.5">/</span>
              {data.length}
            </span>
          ) : (
            <span>{data.length} pages</span>
          )}
          {/* ATL-026 — Honesty banner: when the server has more pages
              than the (hardcoded) pageSize could fetch, surface it.
              The reviewer needs to know they're looking at a slice, not
              the full corpus. Warning-coloured + explicit count. */}
          {serverTotal !== undefined && serverTotal > data.length && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-warning"
              title={`Server returned ${serverTotal} pages; the dashboard is showing the first ${data.length}. Refine with filters to see specific rows.`}
              data-testid="freshness-truncation-banner"
            >
              <span className="font-medium">Showing {data.length} of {serverTotal}</span>
            </span>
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
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-16 text-center">
                  {/* ATL-027 — Distinguish "genuinely empty" (no data + no
                      filters) from "filtered empty" (data exists but
                      filters hide it). The previous single message
                      ("No pages match your filters" + Clear button)
                      was misleading when there were NO filters to
                      clear — a new-customer "is this thing working?"
                      moment. Now: genuine empty gets a positive
                      onboarding hint; filtered empty keeps the Clear
                      escape hatch. */}
                  {data.length === 0 && activeFilters.length === 0 ? (
                    <div
                      className="flex flex-col items-center gap-2"
                      data-testid="freshness-empty-state-genuine"
                    >
                      <BookOpen className="h-5 w-5 text-muted-foreground/30" />
                      <span className="text-xs text-muted-foreground">No freshness pages yet</span>
                      <span className="text-2xs text-muted-foreground/70">
                        Connect a repo + a Confluence space and refresh to see drift here.
                      </span>
                    </div>
                  ) : (
                    <div
                      className="flex flex-col items-center gap-2"
                      data-testid="freshness-empty-state-filtered"
                    >
                      <Search className="h-5 w-5 text-muted-foreground/30" />
                      <span className="text-xs text-muted-foreground">No pages match your filters</span>
                      <button
                        onClick={clearAllFilters}
                        className="text-2xs text-accent hover:underline"
                      >
                        Clear all filters
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row, rowIdx) => {
                const isFocused = focusedRowIndex === rowIdx;
                return (
                <tr
                  key={row.id}
                  onClick={() => { setFocusedRowIndex(rowIdx); onRowClick(row.original); }}
                  className={`group/row border-b border-border last:border-0 cursor-pointer transition-all duration-150 relative focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset${isFocused ? " bg-accent/5 ring-1 ring-inset ring-accent/25" : " hover:bg-muted/50"}`}
                  tabIndex={0}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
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

// ── Helpers ──────────────────────────────────────────────────────────

// ATL-029 — Anything ≥24h old renders as an absolute date; only the
// last 24h render as relative ("Xh ago" / "Xm ago" / "just now").
// "Today" / "Yesterday" / "Xd ago" / "Xw ago" are gone — they
// depend on the client clock at day boundaries, where a skewed
// laptop (manual time set, timezone drift, post-sleep NTP lag)
// produced visibly wrong labels. The new labels remain correct under
// any skew smaller than the 24h window — and the trust product
// (freshness) stops lying about "Today" at 23:50 when it's really
// already tomorrow on the server clock.
//
// Edge cases handled:
//   - `date` in the future (negative diff) → absolute, never "in 2h"
//   - `date` ≥1y old → absolute label includes the year
//   - exported for `formatRelative.test.ts` to drive deterministic
//     `now` without relying on `vi.useFakeTimers`.
export function formatRelative(dateStr: string, now: Date = new Date()): string {
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const ONE_DAY_MS = 24 * ONE_HOUR_MS;
  if (diffMs < 0 || diffMs >= ONE_DAY_MS) {
    const sameYear = date.getFullYear() === now.getFullYear();
    return date.toLocaleDateString(
      "en-US",
      sameYear
        ? { month: "short", day: "numeric" }
        : { month: "short", day: "numeric", year: "numeric" },
    );
  }
  const diffHours = Math.floor(diffMs / ONE_HOUR_MS);
  if (diffHours >= 1) return `${diffHours}h ago`;
  const diffMin = Math.floor(diffMs / (60 * 1000));
  if (diffMin >= 1) return `${diffMin}m ago`;
  return "just now";
}

// 2026-05-15 — `renderStaleSince` helper removed alongside the Priority
// column's "Drifting since … / Stale since …" subtitle. The Drift
// column already shows the meaningful gap (days between code-change
// and doc-update). The `transitionedAt` field stays on FreshnessItem
// for other consumers (and `formatRelative` below is still used).

