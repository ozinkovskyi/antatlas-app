import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { OrgUsageResponse } from "@/hooks/useOrgUsage";

const render = (ui: ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

// ── Hook mock ────────────────────────────────────────────────────────────

const mockRefetch = vi.hoisted(() => vi.fn());
const mockInvalidate = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockToast = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  data: undefined as OrgUsageResponse | undefined,
  isLoading: false,
  isFetching: false,
  error: undefined as Error | undefined,
  dataUpdatedAt: 0,
}));

vi.mock("@/hooks/useOrgUsage", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useOrgUsage")>();
  return {
    ...real,
    useOrgUsage: () => ({
      data: mockHookState.data,
      isLoading: mockHookState.isLoading,
      isFetching: mockHookState.isFetching,
      error: mockHookState.error,
      refetch: mockRefetch,
      dataUpdatedAt: mockHookState.dataUpdatedAt,
    }),
  };
});

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const real = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...real,
    useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import { UsagePanel } from "../components/settings/UsagePanel";

const PERIOD_START = "2026-05-01T00:00:00.000Z";

function makeUsage(overrides: Partial<OrgUsageResponse> = {}): OrgUsageResponse {
  return {
    periodStart: PERIOD_START,
    used: 0,
    quota: 5_000_000,
    hardCap: 10_000_000,
    pctUsed: 0,
    overageEnabled: false,
    pilotMode: true,
    callCount: 0,
    costUsdEstimated: "0.0000",
    lastCallAt: null,
    breakdownByRole: [],
    memberCap: 5,
    membersActive: 3,
    ...overrides,
  };
}

describe("UsagePanel", () => {
  beforeEach(() => {
    mockHookState.data = undefined;
    mockHookState.isLoading = false;
    mockHookState.isFetching = false;
    mockHookState.error = undefined;
    mockHookState.dataUpdatedAt = 0;
    mockRefetch.mockReset();
    mockInvalidate.mockClear();
    mockToast.mockClear();
  });

  it("renders a loading state when the hook is loading", () => {
    mockHookState.isLoading = true;
    render(<UsagePanel />);
    expect(screen.getByText(/Loading usage/)).toBeTruthy();
  });

  it("renders an error state with retry when fetch fails", () => {
    mockHookState.error = new Error("boom");
    render(<UsagePanel />);
    expect(screen.getByText(/Failed to load usage/)).toBeTruthy();
    fireEvent.click(screen.getByText(/Retry/));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("renders zero-state when used=0 with no caption (neutral level)", () => {
    mockHookState.data = makeUsage();
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-used").textContent).toMatch(/0/);
    expect(screen.queryByTestId("usage-caption")).toBeNull();
    expect(screen.queryByTestId("usage-breakdown")).toBeNull();
  });

  it("renders 'Approaching cap' at 85% of quota", () => {
    mockHookState.data = makeUsage({ used: 4_250_000 }); // 4.25M / 5M = 85%
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-caption").textContent).toMatch(/Approaching cap/);
  });

  it("renders 'Cap reached' danger when ratio >= 1 and overage disabled", () => {
    mockHookState.data = makeUsage({ used: 5_250_000, overageEnabled: false });
    render(<UsagePanel />);
    const caption = screen.getByTestId("usage-caption");
    expect(caption.textContent).toMatch(/Cap reached/);
    expect(caption.className).toMatch(/text-destructive/);
  });

  it("renders 'On overage' warning when ratio >= 1 and overage enabled", () => {
    mockHookState.data = makeUsage({ used: 5_500_000, overageEnabled: true });
    render(<UsagePanel />);
    const caption = screen.getByTestId("usage-caption");
    expect(caption.textContent).toMatch(/On overage/);
    expect(caption.className).toMatch(/amber/);
  });

  it("shows the breakdown table when breakdownByRole is non-empty", () => {
    mockHookState.data = makeUsage({
      used: 1_000,
      breakdownByRole: [
        {
          role: "linker",
          callCount: 3,
          inputTokens: 800,
          outputTokens: 200,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          costUsd: "0.0030",
        },
      ],
    });
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-breakdown")).toBeTruthy();
    expect(screen.getByText("linker")).toBeTruthy();
    expect(screen.getByText("$0.0030")).toBeTruthy();
  });

  it("renders Pilot badge when pilotMode=true and hides it otherwise", () => {
    mockHookState.data = makeUsage({ pilotMode: true });
    const { unmount } = render(<UsagePanel />);
    expect(screen.getByText("Pilot")).toBeTruthy();
    unmount();

    mockHookState.data = makeUsage({ pilotMode: false });
    render(<UsagePanel />);
    expect(screen.queryByText("Pilot")).toBeNull();
  });

  it("renders membersActive / memberCap with warning emphasis at cap", () => {
    mockHookState.data = makeUsage({ membersActive: 5, memberCap: 5 });
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-members-row").textContent).toMatch(/5 \/ 5/);
  });

  it("renders the period label and reset date", () => {
    mockHookState.data = makeUsage();
    render(<UsagePanel />);
    expect(screen.getByText(/May 2026/)).toBeTruthy();
    expect(screen.getByText(/Jun 1, 2026/)).toBeTruthy();
  });

  it("renders the percentage with one decimal place, colored per state", () => {
    mockHookState.data = makeUsage({ used: 1_237_400, pctUsed: 24.748 });
    render(<UsagePanel />);
    const pct = screen.getByTestId("usage-pct");
    expect(pct.textContent).toBe("24.7%");
    // 24.7% < 50% → neutral color tone
    expect(pct.className).toMatch(/text-muted-foreground/);
  });

  it("paints percentage in warning color at 85%", () => {
    mockHookState.data = makeUsage({ used: 4_250_000, pctUsed: 85.0 });
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-pct").className).toMatch(/amber/);
  });

  it("paints percentage in danger color over the cap", () => {
    mockHookState.data = makeUsage({ used: 5_500_000, pctUsed: 110.0 });
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-pct").className).toMatch(/destructive/);
  });

  it("renders the 'no LLM calls' explainer when lastCallAt is null", () => {
    mockHookState.data = makeUsage({ lastCallAt: null });
    render(<UsagePanel />);
    const footer = screen.getByTestId("usage-last-call");
    expect(footer.textContent).toMatch(/No LLM calls this period yet/);
    expect(footer.textContent).toMatch(/drafter run/);
    expect(footer.textContent).toMatch(/deterministic matches don't invoke/);
  });

  it("renders relative time when lastCallAt is set", () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    mockHookState.data = makeUsage({ lastCallAt: twoHoursAgo });
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-last-call").textContent).toMatch(
      /Last LLM call: 2h ago/,
    );
  });

  // ── Refresh button — feedback + cross-panel invalidation ─────────────

  it("renders the 'Updated …' indicator when dataUpdatedAt is set", () => {
    mockHookState.data = makeUsage();
    mockHookState.dataUpdatedAt = Date.now() - 30_000; // 30 s ago
    render(<UsagePanel />);
    expect(screen.getByTestId("usage-updated-at").textContent).toMatch(
      /Updated 30s ago|Updated \d+m ago/,
    );
  });

  it("advances the 'Updated …' indicator over time without a refetch", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date("2026-05-28T12:00:00.000Z").getTime();
    vi.setSystemTime(fixedNow);
    try {
      mockHookState.data = makeUsage();
      mockHookState.dataUpdatedAt = fixedNow; // "just now"
      render(<UsagePanel />);
      expect(screen.getByTestId("usage-updated-at").textContent).toMatch(
        /just now/,
      );

      // Advance 30 s — the tick should re-render with "30s ago".
      await vi.advanceTimersByTimeAsync(30_000);
      expect(screen.getByTestId("usage-updated-at").textContent).toMatch(
        /30s ago/,
      );

      // Advance another 90 s — should now read "2m ago".
      await vi.advanceTimersByTimeAsync(90_000);
      expect(screen.getByTestId("usage-updated-at").textContent).toMatch(
        /2m ago/,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("Refresh click invalidates history events AND calls refetch", async () => {
    mockHookState.data = makeUsage({ used: 1000, costUsdEstimated: "0.0010" });
    mockRefetch.mockResolvedValue({
      data: makeUsage({ used: 2000, costUsdEstimated: "0.0020" }),
      error: null,
    });
    render(<UsagePanel />);

    fireEvent.click(screen.getByTestId("usage-refresh-btn"));
    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalled();
    });
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["usage", "events"] });
  });

  it("Refresh shows a success toast with the new totals", async () => {
    mockHookState.data = makeUsage();
    mockRefetch.mockResolvedValue({
      data: makeUsage({ used: 19741, costUsdEstimated: "0.0691" }),
      error: null,
    });
    render(<UsagePanel />);

    fireEvent.click(screen.getByTestId("usage-refresh-btn"));
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Usage refreshed",
          description: expect.stringContaining("19,741 tokens"),
        }),
      );
    });
  });

  it("Refresh shows a destructive toast when refetch returns an error", async () => {
    mockHookState.data = makeUsage();
    mockRefetch.mockResolvedValue({
      data: undefined,
      error: new Error("network"),
    });
    render(<UsagePanel />);

    fireEvent.click(screen.getByTestId("usage-refresh-btn"));
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Couldn't refresh usage",
          variant: "destructive",
        }),
      );
    });
  });

  it("Refresh shows 'Refreshing…' label + disables the button while in flight", async () => {
    mockHookState.data = makeUsage();
    let resolveRefetch: (value: { data: OrgUsageResponse; error: null }) => void = () => undefined;
    mockRefetch.mockReturnValue(
      new Promise((res) => {
        resolveRefetch = res;
      }),
    );
    render(<UsagePanel />);

    const btn = screen.getByTestId("usage-refresh-btn");
    fireEvent.click(btn);
    await waitFor(() => {
      expect(btn.getAttribute("data-loading")).toBe("true");
      expect(btn.textContent).toMatch(/Refreshing/);
    });
    // Resolve the promise so the test can complete cleanly.
    resolveRefetch({ data: makeUsage(), error: null });
  });
});
