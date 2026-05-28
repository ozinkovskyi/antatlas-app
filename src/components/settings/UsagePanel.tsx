import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Info, Loader2, RefreshCw } from "lucide-react";
import { useOrgUsage, type OrgUsageResponse } from "@/hooks/useOrgUsage";
import { useNowTick } from "@/hooks/useNowTick";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

// Minimum spinner display time. A refetch can complete in <50ms when the
// counter row is hot in Postgres' page cache — the spinner barely flashes
// and the click reads as "did nothing happened?". 500ms is the well-known
// floor for "I saw the action take effect" without dragging the UX.
const MIN_REFRESH_MS = 500;

// Read-only "AI usage this period" card for the Settings page. Reads
// GET /api/v1/usage every 30 s and renders tokens/quota progress, est
// cost, members vs cap, and a per-role breakdown. Enforcement is still
// deferred backend-side; the "Cap reached" caption is defensive copy.

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 1 : 2)}K`;
  return n.toLocaleString("en-US");
}

function formatPeriodLabel(iso: string): string {
  const d = new Date(iso);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function formatResetDate(iso: string): string {
  const d = new Date(iso);
  // Period spans the calendar month; reset is the first of the NEXT month.
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return `${MONTH_NAMES[next.getUTCMonth()].slice(0, 3)} ${next.getUTCDate()}, ${next.getUTCFullYear()}`;
}

interface UsageState {
  // 0 → empty bar (no fill), 1 → full bar, > 1 → overflow (capped at hardCap/quota)
  ratio: number;
  fillPct: number;       // 0–100 (clamped for the visual bar)
  level: "neutral" | "info" | "warning" | "danger";
  caption: string | null;
  barClass: string;      // Tailwind background utility for the filled portion
}

function computeUsageState(data: OrgUsageResponse): UsageState {
  const ratio = data.quota > 0 ? data.used / data.quota : 0;
  const hardRatio = data.hardCap > 0 ? data.used / data.hardCap : 0;
  // Visual bar fills against the hard cap so over-quota orgs see the
  // remaining ceiling, not a saturated bar.
  const fillPct = Math.min(100, Math.max(0, hardRatio * 100));

  if (ratio < 0.5) {
    return { ratio, fillPct, level: "neutral", caption: null, barClass: "bg-muted-foreground/40" };
  }
  if (ratio < 0.8) {
    return { ratio, fillPct, level: "info", caption: null, barClass: "bg-primary/70" };
  }
  if (ratio < 1.0) {
    return {
      ratio,
      fillPct,
      level: "warning",
      caption: "Approaching cap",
      barClass: "bg-amber-500",
    };
  }
  if (data.overageEnabled) {
    return {
      ratio,
      fillPct,
      level: "warning",
      caption: "On overage — usage above the included quota",
      barClass: "bg-amber-500",
    };
  }
  return {
    ratio,
    fillPct,
    level: "danger",
    caption: "Cap reached — calls will block once enforcement is enabled",
    barClass: "bg-destructive",
  };
}

function captionClass(level: UsageState["level"]): string {
  if (level === "danger") return "text-destructive";
  if (level === "warning") return "text-amber-600 dark:text-amber-500";
  return "text-muted-foreground";
}

function pctClass(level: UsageState["level"]): string {
  if (level === "danger") return "text-destructive";
  if (level === "warning") return "text-amber-600 dark:text-amber-500";
  if (level === "info") return "text-primary";
  return "text-muted-foreground";
}

// Compact relative-time formatter for "Last LLM call: 2h ago". Mirrors
// the shape already used elsewhere in the dashboard for "X ago" copy.
// `now` is REQUIRED — passing it from a `useNowTick` value makes React
// re-render the component every tick so the displayed value advances
// with the wall clock instead of freezing on whatever the last fetch
// happened to land on.
function formatRelative(iso: string, now: number): string {
  const diffMs = now - new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function UsagePanel() {
  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useOrgUsage();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // 10 s tick drives the "Updated …" + "Last LLM call …" relative-time
  // displays so they advance with the wall clock between fetches —
  // tighter than 30 s so the "just now" → "10s ago" transition feels
  // alive on first view, but light enough to be free at 1 panel × 6/min.
  const now = useNowTick(10_000);
  // Local spinner-min latch. TanStack's isFetching can drop to false
  // before MIN_REFRESH_MS elapses; this keeps the spinner visible long
  // enough for the click to feel responsive.
  const [refreshing, setRefreshing] = useState(false);
  const showSpinner = refreshing || isFetching;

  async function handleRefresh(): Promise<void> {
    setRefreshing(true);
    const startedAt = Date.now();
    try {
      // Invalidate BOTH the snapshot AND the history list so a single
      // click refreshes the whole AI-usage surface, not just this card.
      const [result] = await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ["usage", "events"] }),
      ]);
      const elapsed = Date.now() - startedAt;
      if (elapsed < MIN_REFRESH_MS) {
        await new Promise((r) => setTimeout(r, MIN_REFRESH_MS - elapsed));
      }
      if (result.error) {
        toast({
          title: "Couldn't refresh usage",
          description:
            result.error instanceof Error
              ? result.error.message
              : "Try again in a moment.",
          variant: "destructive",
        });
      } else if (result.data) {
        toast({
          title: "Usage refreshed",
          description: `${result.data.used.toLocaleString(
            "en-US",
          )} tokens · $${result.data.costUsdEstimated} this period`,
        });
      }
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card" data-testid="usage-panel">
      <div className="border-b border-border px-4 py-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-foreground">AI usage</h2>
          {data && (
            <div className="text-xs text-muted-foreground mt-0.5">
              Period: {formatPeriodLabel(data.periodStart)} (UTC) · resets {formatResetDate(data.periodStart)}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {dataUpdatedAt > 0 && (
            <span
              className="text-2xs text-muted-foreground tabular-nums"
              data-testid="usage-updated-at"
            >
              Updated {formatRelative(new Date(dataUpdatedAt).toISOString(), now)}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void handleRefresh();
            }}
            disabled={showSpinner}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-foreground hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            aria-label="Refresh usage"
            data-testid="usage-refresh-btn"
            data-loading={showSpinner ? "true" : "false"}
          >
            <RefreshCw className={`h-3 w-3 ${showSpinner ? "animate-spin" : ""}`} />
            {showSpinner ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <div className="px-4 py-4 space-y-5">
        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading usage…
          </div>
        )}

        {error && !isLoading && (
          <div className="rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-destructive flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <div>Failed to load usage.</div>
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

        {data && !isLoading && (
          <UsageBody data={data} now={now} />
        )}
      </div>
    </section>
  );
}

function UsageBody({ data, now }: { data: OrgUsageResponse; now: number }) {
  const state = computeUsageState(data);

  return (
    <>
      {/* Tokens row */}
      <div className="space-y-2" data-testid="usage-tokens-row">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-2xl font-semibold text-foreground tabular-nums" data-testid="usage-used">
              {formatTokens(data.used)}
              <span className="text-sm font-normal text-muted-foreground ml-1.5">
                / {formatTokens(data.quota)} tokens
              </span>
              <span
                data-testid="usage-pct"
                className={`text-sm font-medium tabular-nums ml-2 ${pctClass(state.level)}`}
              >
                {data.pctUsed.toFixed(1)}%
              </span>
            </div>
            {state.caption && (
              <div className={`text-xs mt-1 ${captionClass(state.level)}`} data-testid="usage-caption">
                {state.caption}
              </div>
            )}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {data.callCount.toLocaleString("en-US")} call{data.callCount === 1 ? "" : "s"}
          </div>
        </div>
        <div
          className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
          role="progressbar"
          aria-valuenow={Math.round(state.fillPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 ease-out ${state.barClass}`}
            style={{ width: `${state.fillPct}%` }}
            data-testid="usage-bar-fill"
          />
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums">
          <span>0</span>
          <span>quota {formatTokens(data.quota)}</span>
          <span>hard cap {formatTokens(data.hardCap)}</span>
        </div>
      </div>

      {/* Cost row */}
      <div className="flex items-center justify-between" data-testid="usage-cost-row">
        <div className="text-sm text-foreground">
          Estimated cost
          <Tooltip>
            <TooltipTrigger asChild>
              <Info className="inline h-3 w-3 ml-1 text-muted-foreground cursor-help" />
            </TooltipTrigger>
            <TooltipContent>
              <p className="max-w-xs text-xs">
                Computed locally from token counts at published Anthropic
                rates. Actual invoice may differ ±1-5% (rounding, retried
                requests, mid-month rate changes).
              </p>
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="font-mono text-sm text-foreground tabular-nums">
          ${data.costUsdEstimated}
        </div>
      </div>

      {/* Last LLM call — transparency footer. Answers "is anything
          actually firing?" without needing the history view. When null,
          surfaces the explainer so a re-sync that didn't invoke LLM
          doesn't read as a tracking bug. */}
      <div
        className="text-xs text-muted-foreground italic"
        data-testid="usage-last-call"
      >
        {data.lastCallAt ? (
          <>
            Last LLM call: {formatRelative(data.lastCallAt, now)}
          </>
        ) : (
          <>
            No LLM calls this period yet — cost is incurred per drafter run,
            doc-generation section, summarizer on stale transitions, and
            linker on ambiguous matches. Re-syncs that hit strong
            deterministic matches don't invoke the LLM.
          </>
        )}
      </div>

      {/* Members row */}
      <div className="flex items-center justify-between" data-testid="usage-members-row">
        <div className="text-sm text-foreground flex items-center gap-2">
          Members
          {data.pilotMode && (
            <span className="inline-flex items-center rounded-full bg-primary/10 text-primary px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide">
              Pilot
            </span>
          )}
        </div>
        <div className="text-sm tabular-nums">
          <span className={data.membersActive >= data.memberCap ? "text-amber-600 dark:text-amber-500 font-medium" : "text-foreground"}>
            {data.membersActive}
          </span>
          <span className="text-muted-foreground"> / {data.memberCap}</span>
        </div>
      </div>

      {/* Breakdown table */}
      {data.breakdownByRole.length > 0 && (
        <div className="pt-2" data-testid="usage-breakdown">
          <div className="text-xs font-medium text-muted-foreground mb-2">By operation</div>
          <div className="rounded-md border border-border overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-1.5 font-normal">Role</th>
                  <th className="text-right px-3 py-1.5 font-normal">Calls</th>
                  <th className="text-right px-3 py-1.5 font-normal">Tokens</th>
                  <th className="text-right px-3 py-1.5 font-normal">Cost</th>
                </tr>
              </thead>
              <tbody>
                {data.breakdownByRole.map((row) => {
                  const tokens =
                    row.inputTokens +
                    row.outputTokens +
                    row.cacheReadInputTokens +
                    row.cacheCreationInputTokens;
                  return (
                    <tr key={row.role} className="border-t border-border">
                      <td className="px-3 py-1.5 text-foreground">{row.role}</td>
                      <td className="px-3 py-1.5 text-right text-foreground tabular-nums">
                        {row.callCount.toLocaleString("en-US")}
                      </td>
                      <td className="px-3 py-1.5 text-right text-muted-foreground tabular-nums">
                        {formatTokens(tokens)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono text-foreground tabular-nums">
                        ${row.costUsd}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
