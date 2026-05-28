import { useState, useMemo } from "react";
import { useAuth } from "@clerk/clerk-react";
import { AlertCircle, Download, Loader2 } from "lucide-react";
import {
  useUsageEvents,
  type UseUsageEventsOptions,
  buildUsageEventsCsvUrl,
} from "@/hooks/useUsageEvents";
import { useNowTick } from "@/hooks/useNowTick";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { API_URL } from "@/lib/api";

// AI usage history — paginated, filterable journal of AiUsageEvent rows.
// Lives below the snapshot UsagePanel on the Settings page.
//
// Filters: date range (presets + free input), role multi-select.
// Output: paginated table + CSV download. CSV uses the same filters.

const ROLE_OPTIONS = [
  "linker",
  "summarizer",
  "drafter",
  "drafter-fast",
  "docgen",
] as const;

const PRESETS = [
  { label: "This month", days: null as null | number },
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
];

function isoStartOfUTCMonth(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  ).toISOString();
}

function isoNDaysAgo(n: number): string {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

function fmtRelative(iso: string, now: number): string {
  const diff = now - new Date(iso).getTime();
  const secs = Math.max(0, Math.floor(diff / 1000));
  if (secs < 10) return "just now";
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function fmtAbsolute(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("en-US");
}

export function UsageHistoryPanel() {
  const { getToken } = useAuth();
  // 30 s tick — rows in the table show relative times that should still
  // advance when the user is just reading without clicking Refresh. 30 s
  // is enough at table-row granularity (minutes/hours, no seconds-level
  // display); paying for the 6/min re-render once per panel is free.
  const now = useNowTick(30_000);
  const [page, setPage] = useState(1);
  // 20 rows is the chosen surface size — wide enough to give a meaningful
  // glance at recent activity, narrow enough that the table doesn't
  // dominate the Settings page vertical real estate. Backend allows up
  // to 200; bump pageSize here if a denser view is ever asked for.
  const [pageSize] = useState(20);
  const [from, setFrom] = useState<string>(isoStartOfUTCMonth(new Date()));
  const [to, setTo] = useState<string>(new Date().toISOString());
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);

  const options = useMemo<UseUsageEventsOptions>(
    () => ({
      from,
      to,
      roles: selectedRoles.length > 0 ? selectedRoles : undefined,
      page,
      pageSize,
    }),
    [from, to, selectedRoles, page, pageSize],
  );

  const { data, isLoading, error, refetch, isFetching } = useUsageEvents(options);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  function applyPreset(days: number | null): void {
    setPage(1);
    if (days === null) {
      setFrom(isoStartOfUTCMonth(new Date()));
    } else {
      setFrom(isoNDaysAgo(days));
    }
    setTo(new Date().toISOString());
  }

  function toggleRole(role: string): void {
    setPage(1);
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  }

  async function downloadCsv(): Promise<void> {
    const url = buildUsageEventsCsvUrl(API_URL, options);
    const token = await getToken();
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download =
      res.headers
        .get("content-disposition")
        ?.match(/filename="([^"]+)"/)?.[1] ?? "ai-usage.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
  }

  return (
    <section
      className="rounded-lg border border-border bg-card"
      data-testid="usage-history-panel"
    >
      <div className="border-b border-border px-4 py-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-foreground">AI usage history</h2>
          <div className="text-xs text-muted-foreground mt-0.5">
            One row per Claude call. Use for analytics &amp; cost attribution.
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void downloadCsv();
          }}
          disabled={isFetching || !data || data.total === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="usage-history-csv"
        >
          <Download className="h-3 w-3" />
          Download CSV
        </button>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2" data-testid="usage-history-filters">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applyPreset(p.days)}
              className="rounded-full border border-border px-2 py-0.5 text-2xs text-muted-foreground hover:bg-muted transition-colors"
            >
              {p.label}
            </button>
          ))}
          <span className="text-2xs text-muted-foreground mx-1">·</span>
          {ROLE_OPTIONS.map((role) => {
            const active = selectedRoles.includes(role);
            return (
              <button
                key={role}
                type="button"
                onClick={() => toggleRole(role)}
                className={`rounded-full px-2 py-0.5 text-2xs transition-colors ${
                  active
                    ? "bg-primary/10 text-primary border border-primary/30"
                    : "border border-border text-muted-foreground hover:bg-muted"
                }`}
                data-testid={`role-chip-${role}`}
                data-active={active ? "true" : "false"}
              >
                {role}
              </button>
            );
          })}
        </div>

        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading history…
          </div>
        )}

        {error && !isLoading && (
          <div className="rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-destructive flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <div>Failed to load usage history.</div>
              <button
                type="button"
                onClick={() => refetch()}
                className="mt-1 text-xs underline underline-offset-2 hover:opacity-80"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {data && !isLoading && data.rows.length === 0 && (
          <div
            className="text-sm text-muted-foreground italic"
            data-testid="usage-history-empty"
          >
            No LLM calls match these filters yet. Cost is incurred per drafter
            run, doc-generation section, summarizer on stale transitions, and
            linker on ambiguous matches.
          </div>
        )}

        {data && !isLoading && data.rows.length > 0 && (
          <>
            <div className="rounded-md border border-border overflow-hidden">
              <table className="w-full text-xs" data-testid="usage-history-table">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-1.5 font-normal">When</th>
                    <th className="text-left px-3 py-1.5 font-normal">Role</th>
                    <th className="text-left px-3 py-1.5 font-normal">Model</th>
                    <th className="text-right px-3 py-1.5 font-normal">Tokens</th>
                    <th className="text-right px-3 py-1.5 font-normal">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id} className="border-t border-border">
                      <td className="px-3 py-1.5 text-foreground tabular-nums">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help">{fmtRelative(r.createdAt, now)}</span>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p className="text-xs">{fmtAbsolute(r.createdAt)}</p>
                          </TooltipContent>
                        </Tooltip>
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="inline-flex items-center rounded-full bg-muted/40 px-1.5 py-0.5 text-2xs text-muted-foreground">
                          {r.role}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-muted-foreground">{r.model}</td>
                      <td className="px-3 py-1.5 text-right text-foreground tabular-nums">
                        {formatTokens(r.totalTokens)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono text-foreground tabular-nums">
                        ${r.usdCost}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              className="flex items-center justify-between text-xs text-muted-foreground"
              data-testid="usage-history-pagination"
            >
              <div className="tabular-nums">
                Page {data.page} of {totalPages} · {data.total} events · $
                {data.costUsdSum} filtered
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="rounded-md border border-border px-2 py-1 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Prev
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="rounded-md border border-border px-2 py-1 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
