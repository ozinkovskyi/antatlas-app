import { useState, useMemo } from "react";
import { mockFreshnessData } from "@/data/mockData";
import SummaryBar from "@/components/dashboard/SummaryBar";
import FreshnessTable from "@/components/dashboard/FreshnessTable";
import DetailPanel from "@/components/dashboard/DetailPanel";
import type { FreshnessItem } from "@/data/types";
import { computePriority } from "@/lib/freshness";
import { useReviewState, type ReviewState } from "@/lib/reviewState";

export default function FreshnessPage() {
  const [selectedItem, setSelectedItem] = useState<FreshnessItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  const data = mockFreshnessData;
  const { stored, setItemState } = useReviewState();

  const reviewStateMap = useMemo(() => {
    const map: Record<string, ReviewState> = {};
    data.forEach((item) => {
      if (stored[item.id]) {
        map[item.id] = stored[item.id];
      } else {
        const { level } = computePriority(item);
        map[item.id] = level === "low" ? "reviewed" : "needs_review";
      }
    });
    return map;
  }, [data, stored]);

  const counts = useMemo(() => ({
    green: data.filter((d) => d.status === "green").length,
    yellow: data.filter((d) => d.status === "yellow").length,
    red: data.filter((d) => d.status === "red").length,
  }), [data]);

  const needsReviewCount = useMemo(
    () => Object.values(reviewStateMap).filter((s) => s === "needs_review").length,
    [reviewStateMap],
  );

  const totalSpaces = useMemo(() => new Set(data.map((d) => d.space)).size, [data]);

  const filtered = useMemo(() => {
    if (!statusFilter) return data;
    return data.filter((d) => d.status === statusFilter);
  }, [data, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between">
        <h1 className="text-base font-bold text-foreground tracking-tight">Freshness</h1>
      </div>

      <SummaryBar
        counts={counts}
        activeFilter={statusFilter}
        onFilter={setStatusFilter}
        totalPages={data.length}
        totalSpaces={totalSpaces}
        needsReviewCount={needsReviewCount}
      />

      <FreshnessTable
        data={filtered}
        onRowClick={setSelectedItem}
        reviewState={reviewStateMap}
        onReviewStateChange={setItemState}
      />

      {selectedItem && (
        <DetailPanel item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}
