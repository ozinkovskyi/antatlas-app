import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { UsageEventsResponse } from "@/hooks/useUsageEvents";

const render = (ui: ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

const mockRefetch = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  data: undefined as UsageEventsResponse | undefined,
  isLoading: false,
  isFetching: false,
  error: undefined as Error | undefined,
}));

vi.mock("@/hooks/useUsageEvents", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useUsageEvents")>();
  return {
    ...real,
    useUsageEvents: () => ({
      data: mockHookState.data,
      isLoading: mockHookState.isLoading,
      isFetching: mockHookState.isFetching,
      error: mockHookState.error,
      refetch: mockRefetch,
    }),
  };
});

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: vi.fn().mockResolvedValue("test-jwt") }),
}));

import { UsageHistoryPanel } from "../components/settings/UsageHistoryPanel";

function makeResponse(
  overrides: Partial<UsageEventsResponse> = {},
): UsageEventsResponse {
  return {
    rows: [],
    page: 1,
    pageSize: 10,
    total: 0,
    costUsdSum: "0.0000",
    tokensSum: 0,
    from: "2026-05-01T00:00:00.000Z",
    to: "2026-05-28T00:00:00.000Z",
    ...overrides,
  };
}

const SAMPLE_ROW = {
  id: "evt-1",
  createdAt: new Date(Date.now() - 30 * 60_000).toISOString(),
  role: "drafter",
  model: "claude-sonnet-4-6",
  inputTokens: 3500,
  outputTokens: 800,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  totalTokens: 4300,
  usdCost: "0.022500",
  jobId: "job-1",
  anthropicMessageId: "msg_abc",
};

describe("UsageHistoryPanel", () => {
  beforeEach(() => {
    mockHookState.data = undefined;
    mockHookState.isLoading = false;
    mockHookState.isFetching = false;
    mockHookState.error = undefined;
    mockRefetch.mockClear();
  });

  it("renders a loading state", () => {
    mockHookState.isLoading = true;
    render(<UsageHistoryPanel />);
    expect(screen.getByText(/Loading history/)).toBeTruthy();
  });

  it("renders an error state with retry", () => {
    mockHookState.error = new Error("boom");
    render(<UsageHistoryPanel />);
    expect(screen.getByText(/Failed to load usage history/)).toBeTruthy();
    fireEvent.click(screen.getByText(/Retry/));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("renders an explainer empty state when no rows match", () => {
    mockHookState.data = makeResponse({ rows: [], total: 0 });
    render(<UsageHistoryPanel />);
    const empty = screen.getByTestId("usage-history-empty");
    expect(empty.textContent).toMatch(/No LLM calls match/);
    expect(empty.textContent).toMatch(/drafter run/);
  });

  it("renders rows + pagination + filtered totals", () => {
    mockHookState.data = makeResponse({
      rows: [SAMPLE_ROW],
      total: 137,
      costUsdSum: "1.4521",
    });
    render(<UsageHistoryPanel />);
    const table = screen.getByTestId("usage-history-table");
    expect(table).toBeTruthy();
    expect(table.textContent).toMatch(/drafter/);
    expect(table.textContent).toMatch(/claude-sonnet-4-6/);
    expect(screen.getByText("$0.022500")).toBeTruthy();
    expect(screen.getByTestId("usage-history-pagination").textContent).toMatch(
      /Page 1 of 14 · 137 events · \$1\.4521 filtered/,
    );
  });

  it("renders role filter chips; clicking toggles active state", () => {
    mockHookState.data = makeResponse({ rows: [SAMPLE_ROW], total: 1 });
    render(<UsageHistoryPanel />);
    const chip = screen.getByTestId("role-chip-drafter");
    expect(chip.getAttribute("data-active")).toBe("false");
    fireEvent.click(chip);
    expect(chip.getAttribute("data-active")).toBe("true");
  });

  it("disables CSV button when no data is available", () => {
    mockHookState.data = makeResponse({ rows: [], total: 0 });
    render(<UsageHistoryPanel />);
    expect(screen.getByTestId("usage-history-csv")).toHaveProperty("disabled", true);
  });

  it("enables CSV button when rows are present", () => {
    mockHookState.data = makeResponse({ rows: [SAMPLE_ROW], total: 1 });
    render(<UsageHistoryPanel />);
    expect(screen.getByTestId("usage-history-csv")).toHaveProperty("disabled", false);
  });
});
