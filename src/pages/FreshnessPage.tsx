import { useState, useMemo } from "react";
import { mockFreshnessData } from "@/data/mockData";
import SummaryBar from "@/components/dashboard/SummaryBar";
import FreshnessTable from "@/components/dashboard/FreshnessTable";
import DetailPanel from "@/components/dashboard/DetailPanel";
import type { FreshnessItem } from "@/data/types";

export default function FreshnessPage() {
  const [selectedItem, setSelectedItem] = useState<FreshnessItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  const data = mockFreshnessData;

  const counts = useMemo(() => ({
    green: data.filter((d) => d.status === "green").length,
    yellow: data.filter((d) => d.status === "yellow").length,
    red: data.filter((d) => d.status === "red").length,
  }), [data]);

  const totalSpaces = useMemo(() => new Set(data.map((d) => d.space)).size, [data]);

  const filtered = useMemo(() => {
    if (!statusFilter) return data;
    return data.filter((d) => d.status === statusFilter);
  }, [data, statusFilter]);

  return (
    <div className="space-y-4">
      {/* Page header */}
      <div className="flex items-baseline justify-between">
        <h1 className="text-base font-semibold text-foreground tracking-tight">Freshness</h1>
      </div>

      {/* Summary */}
      <SummaryBar
        counts={counts}
        activeFilter={statusFilter}
        onFilter={setStatusFilter}
        totalPages={data.length}
        totalSpaces={totalSpaces}
      />

      {/* Table */}
      <FreshnessTable data={filtered} onRowClick={setSelectedItem} />

      {/* Detail panel */}
      {selectedItem && (
        <DetailPanel item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}