import { useEffect, useMemo, useRef, useState } from "react";
import SummaryBar from "@/components/dashboard/SummaryBar";
import FreshnessTable from "@/components/dashboard/FreshnessTable";
import DetailPanel from "@/components/dashboard/DetailPanel";
import type { FreshnessItem } from "@/data/types";
import { computePriority } from "@/lib/freshness";
import { useReviewState, type ReviewState } from "@/lib/reviewState";
import { useFreshnessPages, useFreshnessSummary } from "@/hooks/useFreshness";

export default function FreshnessPage() {
  const [selectedItem, setSelectedItem] = useState<FreshnessItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<{
    message: string;
    undo: () => void;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const { data: apiData } = useFreshnessPages();
  const { data: summary } = useFreshnessSummary();
  const data: FreshnessItem[] = apiData ?? [];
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
    green: summary ? summary.fresh : data.filter((d) => d.status === "green").length,
    yellow: summary ? summary.drifting : data.filter((d) => d.status === "yellow").length,
    red: summary ? summary.stale + summary.dead : data.filter((d) => d.status === "red").length,
  }), [data, summary]);

  const needsReviewCount = useMemo(
    () => Object.values(reviewStateMap).filter((s) => s === "needs_review").length,
    [reviewStateMap],
  );

  const totalSpaces = useMemo(() => new Set(data.map((d) => d.space)).size, [data]);

  const filtered = useMemo(() => {
    if (!statusFilter) return data;
    return data.filter((d) => d.status === statusFilter);
  }, [data, statusFilter]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const setItemStateWithUndo = (id: string, next: ReviewState) => {
    const prev = reviewStateMap[id] ?? "needs_review";
    if (prev === next) return;

    setItemState(id, next);

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    setUndoToast({
      message: next === "reviewed"
        ? "Marked reviewed"
        : next === "dismissed"
          ? "Dismissed"
          : "Restored to needs review",
      undo: () => setItemState(id, prev),
    });

    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 5000);
  };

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
        onReviewStateChange={setItemStateWithUndo}
      />

      {selectedItem && (
        <DetailPanel item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}

      {undoToast && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
          <span className="text-xs text-foreground">{undoToast.message}</span>
          <button
            onClick={() => {
              undoToast.undo();
              setUndoToast(null);
              if (undoTimerRef.current !== null) {
                window.clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
            }}
            className="text-2xs font-medium text-accent hover:underline"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
