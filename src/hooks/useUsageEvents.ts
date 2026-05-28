import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/hooks/useApi";
import { isMock } from "@/lib/demoMode";

// Mirrors GET /api/v1/usage/events shape. Single-row representation —
// the API computes totalTokens and usdCost server-side so the table
// stays presentational.
export interface UsageEventRow {
  id: string;
  createdAt: string;
  role: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  totalTokens: number;
  usdCost: string;
  jobId: string | null;
  anthropicMessageId: string | null;
}

export interface UsageEventsResponse {
  rows: UsageEventRow[];
  page: number;
  pageSize: number;
  total: number;
  costUsdSum: string;
  tokensSum: number;
  from: string;
  to: string;
}

export interface UseUsageEventsOptions {
  from?: string;
  to?: string;
  roles?: string[];
  page?: number;
  pageSize?: number;
}

function buildQueryString(opts: UseUsageEventsOptions): string {
  const params = new URLSearchParams();
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (opts.roles && opts.roles.length > 0) params.set("role", opts.roles.join(","));
  if (opts.page) params.set("page", String(opts.page));
  if (opts.pageSize) params.set("pageSize", String(opts.pageSize));
  const s = params.toString();
  return s.length > 0 ? `?${s}` : "";
}

const MOCK_FIXTURE: UsageEventsResponse = (() => {
  const now = Date.now();
  const mk = (
    minutesAgo: number,
    role: string,
    model: string,
    inputTokens: number,
    outputTokens: number,
    usdCost: string,
  ): UsageEventRow => ({
    id: `evt-${minutesAgo}`,
    createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
    role,
    model,
    inputTokens,
    outputTokens,
    cacheReadInputTokens: 0,
    cacheCreationInputTokens: 0,
    totalTokens: inputTokens + outputTokens,
    usdCost,
    jobId: `job-${minutesAgo}`,
    anthropicMessageId: `msg_${minutesAgo}`,
  });
  const rows = [
    mk(15, "drafter", "claude-sonnet-4-6", 3500, 800, "0.022500"),
    mk(45, "drafter", "claude-sonnet-4-6", 3200, 740, "0.020700"),
    mk(120, "summarizer", "claude-haiku-4-5-20251001", 600, 150, "0.001350"),
    mk(180, "linker", "claude-haiku-4-5-20251001", 1200, 400, "0.003200"),
    mk(360, "docgen", "claude-sonnet-4-6", 6000, 1500, "0.040500"),
  ];
  const tokensSum = rows.reduce((s, r) => s + r.totalTokens, 0);
  const costSum = rows.reduce((s, r) => s + Number.parseFloat(r.usdCost), 0);
  return {
    rows,
    page: 1,
    pageSize: 50,
    total: rows.length,
    costUsdSum: costSum.toFixed(4),
    tokensSum,
    from: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString(),
    to: new Date(now).toISOString(),
  };
})();

export function useUsageEvents(options: UseUsageEventsOptions = {}) {
  const api = useApi();
  const queryString = buildQueryString(options);
  return useQuery({
    queryKey: [
      "usage",
      "events",
      options.from ?? "default",
      options.to ?? "default",
      (options.roles ?? []).join(","),
      options.page ?? 1,
      options.pageSize ?? 50,
      isMock(),
    ],
    queryFn: async (): Promise<UsageEventsResponse> => {
      if (isMock()) return MOCK_FIXTURE;
      return api.get<UsageEventsResponse>(`/api/v1/usage/events${queryString}`);
    },
    refetchInterval: 30_000,
  });
}

/** Build the absolute URL for the CSV download. Server reads the same
 *  query params as the JSON path; the browser navigates and the
 *  Content-Disposition header triggers an attachment download. */
export function buildUsageEventsCsvUrl(
  apiBase: string,
  options: UseUsageEventsOptions,
): string {
  const params = new URLSearchParams();
  if (options.from) params.set("from", options.from);
  if (options.to) params.set("to", options.to);
  if (options.roles && options.roles.length > 0) params.set("role", options.roles.join(","));
  params.set("format", "csv");
  return `${apiBase}/api/v1/usage/events?${params.toString()}`;
}
