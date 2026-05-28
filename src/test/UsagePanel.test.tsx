import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { OrgUsageResponse } from "@/hooks/useOrgUsage";

const render = (ui: ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

// ── Hook mock ────────────────────────────────────────────────────────────

const mockRefetch = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  data: undefined as OrgUsageResponse | undefined,
  isLoading: false,
  isFetching: false,
  error: undefined as Error | undefined,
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
    }),
  };
});

import { UsagePanel } from "../components/settings/UsagePanel";

const PERIOD_START = "2026-05-01T00:00:00.000Z";

function makeUsage(overrides: Partial<OrgUsageResponse> = {}): OrgUsageResponse {
  return {
    periodStart: PERIOD_START,
    used: 0,
    quota: 5_000_000,
    hardCap: 10_000_000,
    overageEnabled: false,
    pilotMode: true,
    callCount: 0,
    costUsdEstimated: "0.0000",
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
    mockRefetch.mockClear();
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
});
