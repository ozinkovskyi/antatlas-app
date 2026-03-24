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
import { ArrowUpDown, Search } from "lucide-react";
import type { FreshnessItem } from "@/data/types";

const columnHelper = createColumnHelper<FreshnessItem>();

const statusOrder = { red: 0, yellow: 1, green: 2 };

function StatusBadge({ status }: { status: FreshnessItem["status"] }) {
  const styles = {
    red: "bg-destructive/10 text-destructive border-destructive/20",
    yellow: "bg-warning/10 text-warning-foreground border-warning/30",
    green: "bg-success/10 text-success border-success/20",
  };
  const labels = { red: "Stale", yellow: "Warning", green: "Fresh" };

  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${styles[status]}`}>
      {labels[status]}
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
        cell: (info) => <StatusBadge status={info.getValue()} />,
        sortingFn: (a, b) => statusOrder[a.original.status] - statusOrder[b.original.status],
        size: 90,
      }),
      columnHelper.accessor("pageTitle", {
        header: "Page title",
        cell: (info) => <span className="font-medium text-foreground">{info.getValue()}</span>,
        size: 280,
      }),
      columnHelper.accessor("space", {
        header: "Space",
        cell: (info) => <span className="text-muted-foreground">{info.getValue()}</span>,
        size: 120,
      }),
      columnHelper.accessor("staleDays", {
        header: "Stale by",
        cell: (info) => {
          const days = info.getValue();
          return (
            <span className={`tabular-nums ${days > 30 ? "text-destructive font-medium" : days > 7 ? "text-warning-foreground" : "text-muted-foreground"}`}>
              {days === 0 ? "Up to date" : `${days}d`}
            </span>
          );
        },
        size: 80,
      }),
      columnHelper.accessor("lastCodeChange", {
        header: "Last code change",
        cell: (info) => <span className="text-muted-foreground tabular-nums text-xs">{formatDate(info.getValue())}</span>,
        size: 130,
      }),
      columnHelper.accessor("lastDocUpdate", {
        header: "Last doc update",
        cell: (info) => <span className="text-muted-foreground tabular-nums text-xs">{formatDate(info.getValue())}</span>,
        size: 130,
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
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center border-b border-border px-3 py-2">
        <Search className="h-3.5 w-3.5 text-muted-foreground mr-2" />
        <input
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          placeholder="Search pages..."
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border">
                {headerGroup.headers.map((header) => (
                  <th
                    key={header.id}
                    className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider cursor-pointer hover:text-foreground select-none"
                    onClick={header.column.getToggleSortingHandler()}
                    style={{ width: header.getSize() }}
                  >
                    <span className="inline-flex items-center gap-1">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-sm text-muted-foreground">
                  No pages match your filters.
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => onRowClick(row.original)}
                  className="border-b border-border last:border-0 cursor-pointer hover:bg-primary/[0.02] transition-colors"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2.5 text-sm">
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

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
