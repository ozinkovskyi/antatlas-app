import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/hooks/useApi";
import { isMock } from "@/lib/demoMode";

// Backend contract — `GET /api/v1/usage` (packages/api/src/routes/usage.ts).
// Shipped on antatlas-api main. Returns the current UTC-calendar-month
// snapshot of token usage + member-cap state. Read-only, ~30 s freshness.
export interface UsageBreakdownRow {
  role: string;
  callCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  costUsd: string;
}

export interface OrgUsageResponse {
  periodStart: string;
  used: number;
  quota: number;
  hardCap: number;
  // Server-computed: (used / quota) × 100, clamped at hardCapMultiplier × 100%.
  pctUsed: number;
  overageEnabled: boolean;
  pilotMode: boolean;
  callCount: number;
  costUsdEstimated: string;
  // ISO of MAX(AiUsageEvent.createdAt) within the current period, or
  // null if no LLM calls have fired this period.
  lastCallAt: string | null;
  breakdownByRole: UsageBreakdownRow[];
  memberCap: number;
  membersActive: number;
}

const DEFAULT_REFETCH_MS = 30_000;

// Mock fixture for demo / screenshot mode. Realistic small-org numbers
// (~1.2M used of 5M quota) so the panel renders all visual states except
// the "approaching cap" / "cap reached" warnings, which the test matrix
// covers separately.
const MOCK_USAGE: OrgUsageResponse = {
  periodStart: new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  ).toISOString(),
  used: 1_237_400,
  quota: 10_000_000,
  hardCap: 20_000_000,
  pctUsed: 12.37,
  overageEnabled: false,
  pilotMode: true,
  callCount: 412,
  costUsdEstimated: "1.2374",
  lastCallAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  breakdownByRole: [
    {
      role: "linker",
      callCount: 320,
      inputTokens: 384_000,
      outputTokens: 128_000,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: "1.0240",
    },
    {
      role: "summarizer",
      callCount: 70,
      inputTokens: 42_000,
      outputTokens: 10_500,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: "0.0945",
    },
    {
      role: "drafter",
      callCount: 22,
      inputTokens: 77_000,
      outputTokens: 17_600,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: "0.4950",
    },
  ],
  memberCap: 5,
  membersActive: 3,
};

export interface UseOrgUsageOptions {
  refetchIntervalMs?: number;
}

export function useOrgUsage(options: UseOrgUsageOptions = {}) {
  const api = useApi();
  return useQuery({
    queryKey: ["usage", "current", isMock()],
    queryFn: async (): Promise<OrgUsageResponse> => {
      if (isMock()) return MOCK_USAGE;
      return api.get<OrgUsageResponse>("/api/v1/usage");
    },
    refetchInterval: options.refetchIntervalMs ?? DEFAULT_REFETCH_MS,
    // TanStack default: pause polling when tab is hidden. Keeps idle
    // browser tabs from hammering the endpoint while users are away.
  });
}
