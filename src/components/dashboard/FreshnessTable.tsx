import { useMemo, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  flexRender,
  createColumnHelper,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowUpDown, ArrowUp, ArrowDown, Search, ExternalLink, FileCode, Pencil } from "lucide-react";
import type { FreshnessItem } from "@/data/types";

const columnHelper = createColumnHelper<FreshnessItem>();

const statusOrder = { red: 0, yellow: 1, green: 2 };

function StatusDot({ status }: { status: FreshnessItem["status"] }) {
  const styles = {
    red: "bg-destructive",
    yellow: "bg-warning",
    green: "bg-success",
  };
  const labels = { red: "Stale", yellow: "Drifting", green: "Fresh" };

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${styles[status]}`} />
      <span className={`text-xs font-medium ${
        status === "red" ? "text-destructive" : status === "yellow" ? "text-warning-foreground" : "text-muted-foreground"
      }`}>
        {labels[status]}
      </span>
    </span>
  );
}

interface FreshnessTableProps {
  data: FreshnessItem[];
  onRowClick: (item: FreshnessItem) => void;
}

export default function FreshnessTable({ data, onRowClick }: FreshnessTableProps) {
  const [sorting, setSorting] = useState<SortingState>([{ id: "staleDays", desc: true }]);
  const [globalFilter, setGlobalFilter] = useState("");

  const columns = useMemo(
    () => [
      columnHelper.accessor("status", {
        header: "Status",
        cell: (info) => <StatusDot status={info.getValue()} />,
        sortingFn: (a, b) => statusOrder[a.original.status] - statusOrder[b.original.status],
        size: 90,
      }),
      columnHelper.accessor("pageTitle", {
        header: "Page",
        cell: (info) => (
          <span className="font-medium text-foreground truncate block max-w-[240px]" title={info.getValue()}>
            {info.getValue()}
          </span>
        ),
        size: 220,
      }),
      columnHelper.accessor("space", {
        header: "Space",
        cell: (info) => (
          <span className="text-xs text-muted-foreground bg-muted rounded px-1.5 py-0.5">{info.getValue()}</span>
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
      columnHelper.accessor("staleDays", {
        header: "Drift",
        cell: (info) => {
          const days = info.getValue();
          if (days === 0) return <span className="text-xs text-muted-foreground">—</span>;
          return (
            <span className={`text-xs tabular-nums font-medium ${
              days > 30 ? "text-destructive" : days > 7 ? "text-warning-foreground" : "text-muted-foreground"
            }`}>
              {days}d
            </span>
          );
        },
        size: 60,
      }),
      columnHelper.display({
        id: "changedAreas",
        header: "Changed areas",
        cell: (info) => {
          const commits = info.row.original.commits;
          if (commits.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
          const allFiles = commits.flatMap((c) => c.filesChanged);
          const dirs = [...new Set(allFiles.map((f) => f.split("/").slice(0, -1).join("/")))];
          const shown = dirs.slice(0, 2);
          const extra = dirs.length - shown.length;
          return (
            <div className="flex items-center gap-1">
              <FileCode className="h-3 w-3 text-muted-foreground/60 shrink-0" />
              <span className="text-xs font-mono text-muted-foreground truncate max-w-[160px]">
                {shown.join(", ")}
              </span>
              {extra > 0 && <span className="text-2xs text-muted-foreground/40">+{extra}</span>}
            </div>
          );
        },
        size: 180,
      }),
      columnHelper.accessor("lastCodeChange", {
        header: "Code changed",
        cell: (info) => <span className="text-xs text-muted-foreground tabular-nums">{formatRelative(info.getValue())}</span>,
        size: 100,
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
          return (
            <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
              <a
                href={item.confluenceUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="View doc"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`${item.confluenceUrl}#action=edit`}
                target="_blank"
                rel="noopener noreferrer"
                title="Update doc"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors"
              >
                <Pencil className="h-3 w-3" />
              </a>
            </div>
          );
        },
        size: 60,
      }),
    ],
    []
  );

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      {/* Search */}
      <div className="flex items-center border-b border-border px-3 py-2">
        <Search className="h-3.5 w-3.5 text-muted-foreground/60 mr-2" />
        <input
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          placeholder="Filter pages…"
          className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
        />
        {globalFilter && (
          <button onClick={() => setGlobalFilter("")} className="text-2xs text-muted-foreground hover:text-foreground transition-colors">
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border bg-muted/30">
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      className="px-3 py-1.5 text-left text-2xs font-medium text-muted-foreground uppercase tracking-wider cursor-pointer hover:text-foreground select-none transition-colors"
                      onClick={header.column.getToggleSortingHandler()}
                      style={{ width: header.getSize() }}
                    >
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {header.column.getCanSort() && (
                          sorted === "asc" ? <ArrowUp className="h-3 w-3 text-foreground" /> :
                          sorted === "desc" ? <ArrowDown className="h-3 w-3 text-foreground" /> :
                          <ArrowUpDown className="h-2.5 w-2.5 opacity-40" />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-12 text-center text-xs text-muted-foreground">
                  No pages match your filters.
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => onRowClick(row.original)}
                  className="group/row border-b border-border last:border-0 cursor-pointer hover:bg-muted/40 transition-colors"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2 text-xs">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatRelative(dateStr: string): string {
  const now = new Date("2026-03-24");
  const date = new Date(dateStr);
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}