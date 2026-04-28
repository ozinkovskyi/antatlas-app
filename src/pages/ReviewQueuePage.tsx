import { useMemo, useState } from "react";
import { Check, X, Clock, ExternalLink, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { MatchStatus, SignalType } from "@/data/types";
import {
  useReviewQueue,
  useApproveMatch,
  useRejectMatch,
  useDeferMatch,
  type ReviewQueueItem,
} from "@/hooks/useMatchEvidence";
import { useToast } from "@/hooks/use-toast";

const STATUS_TABS: ReadonlyArray<{ status: MatchStatus; label: string }> = [
  { status: "needs_review", label: "Needs review" },
  { status: "auto_linked", label: "Auto-linked" },
  { status: "confirmed", label: "Confirmed" },
  { status: "rejected", label: "Rejected" },
  { status: "deferred", label: "Deferred" },
];

// Mirrors MatchEvidencePanel's SIGNAL_LABEL but used in a tighter row layout.
const SIGNAL_LABEL: Partial<Record<SignalType, string>> = {
  repo_name: "repo name",
  repo_url: "GitHub URL",
  service_name: "service name",
  spec_endpoint: "spec endpoint",
  spec_schema: "spec schema",
  operation_id: "operation id",
  codeowners: "CODEOWNERS",
  file_path: "file path",
  package_name: "package",
  doc_link: "doc link",
  manual_override: "manual",
  system_generated: "system",
  llm_semantic_support: "LLM guess",
};

const PAGE_SIZE = 50;

export default function ReviewQueuePage() {
  const [status, setStatus] = useState<MatchStatus>("needs_review");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error } = useReviewQueue({ status, page, pageSize: PAGE_SIZE });
  const approve = useApproveMatch();
  const reject = useRejectMatch();
  const defer = useDeferMatch();
  const { toast } = useToast();

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const hasMore = data?.hasMore ?? false;
  const showingFrom = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(page * PAGE_SIZE, total);

  const isPending = approve.isPending || reject.isPending || defer.isPending;

  const handleStatusChange = (next: MatchStatus) => {
    setStatus(next);
    setPage(1);
  };

  const handleApprove = (item: ReviewQueueItem) => {
    approve.mutate(
      { matchId: item.matchId },
      {
        onSuccess: () => toast({ title: "Approved", description: item.docSource.title }),
        onError: (err: unknown) => {
          const message = (err as { message?: string })?.message ?? "Unknown error";
          toast({ title: "Approve failed", description: message, variant: "destructive" });
        },
      },
    );
  };

  const handleReject = (item: ReviewQueueItem) => {
    // Backend requires a reason for rejection — prompt inline. Future iteration:
    // open a dialog with prefilled reasons.
    const reason = window.prompt(`Reject "${item.docSource.title}" — reason?`);
    if (!reason) return;
    reject.mutate(
      { matchId: item.matchId, reason },
      {
        onSuccess: () => toast({ title: "Rejected", description: item.docSource.title }),
        onError: (err: unknown) => {
          const message = (err as { message?: string })?.message ?? "Unknown error";
          toast({ title: "Reject failed", description: message, variant: "destructive" });
        },
      },
    );
  };

  const handleDefer = (item: ReviewQueueItem) => {
    defer.mutate(
      { matchId: item.matchId },
      {
        onSuccess: () => toast({ title: "Deferred", description: item.docSource.title }),
        onError: (err: unknown) => {
          const message = (err as { message?: string })?.message ?? "Unknown error";
          toast({ title: "Defer failed", description: message, variant: "destructive" });
        },
      },
    );
  };

  const tabs = useMemo(
    () =>
      STATUS_TABS.map((tab) => ({
        ...tab,
        active: tab.status === status,
      })),
    [status],
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-foreground tracking-tight">Review queue</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Matches the system flagged for human judgment. Approve to confirm; reject to break the link.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-0.5 border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab.status}
            onClick={() => handleStatusChange(tab.status)}
            className={`relative px-3 pb-2 pt-1 text-xs font-medium transition-colors ${
              tab.active
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.active && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-accent" />
            )}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading queue…
        </div>
      ) : isError ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
          Failed to load queue: {(error as { message?: string })?.message ?? "Unknown error"}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-md border border-border bg-surface-subtle px-4 py-8 text-center text-xs text-muted-foreground">
          No matches with status <span className="font-medium text-foreground">{status}</span>.
        </div>
      ) : (
        <div className="rounded-md border border-border bg-card overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-surface-subtle text-2xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Doc</th>
                <th className="px-3 py-2 text-left font-medium">Target</th>
                <th className="px-3 py-2 text-left font-medium">Top signal</th>
                <th className="px-3 py-2 text-right font-medium">Score</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.matchId}
                  data-testid={`queue-row-${item.matchId}`}
                  className="border-t border-border hover:bg-muted/30 transition-colors"
                >
                  <td className="px-3 py-2.5">
                    {item.docSource.url ? (
                      <a
                        href={item.docSource.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-foreground hover:text-accent"
                      >
                        {item.docSource.title}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="font-medium text-foreground">{item.docSource.title}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {item.target ? (
                      <span>
                        <span className="text-2xs uppercase tracking-wide text-muted-foreground/70">
                          {item.target.kind}
                        </span>{" "}
                        <span className="text-foreground">{item.target.name}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {item.topSignalType ? (
                      <span>
                        {SIGNAL_LABEL[item.topSignalType] ?? item.topSignalType}
                        {item.signalCount > 1 && (
                          <span className="ml-1 text-2xs text-muted-foreground/70">
                            +{item.signalCount - 1}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">no signals</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                    {item.score == null ? "—" : Math.round(item.score)}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        data-testid={`approve-${item.matchId}`}
                        onClick={() => handleApprove(item)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1 rounded border border-success/30 px-2 py-1 text-2xs font-medium text-success hover:bg-success/10 transition-colors disabled:opacity-40"
                      >
                        <Check className="h-3 w-3" /> Approve
                      </button>
                      <button
                        data-testid={`reject-${item.matchId}`}
                        onClick={() => handleReject(item)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1 rounded border border-destructive/30 px-2 py-1 text-2xs font-medium text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40"
                      >
                        <X className="h-3 w-3" /> Reject
                      </button>
                      <button
                        data-testid={`defer-${item.matchId}`}
                        onClick={() => handleDefer(item)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted transition-colors disabled:opacity-40"
                      >
                        <Clock className="h-3 w-3" /> Defer
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {showingFrom}–{showingTo} of {total}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40"
            >
              <ChevronLeft className="h-3 w-3" /> Prev
            </button>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={!hasMore}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40"
            >
              Next <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
