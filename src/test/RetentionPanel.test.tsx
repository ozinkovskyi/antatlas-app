import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  FreshnessConfigResponse,
  FreshnessConfigShape,
  RetentionLastRun,
} from "@/hooks/useFreshnessConfig";

const render = (ui: ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

// ── Hook mocks ────────────────────────────────────────────────────────────

const mockMutate = vi.hoisted(() => vi.fn());
const mockRefetch = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  config: undefined as FreshnessConfigResponse | undefined,
  configLoading: false,
  configError: undefined as Error | undefined,
  updateIsPending: false,
  lastRun: undefined as RetentionLastRun | null | undefined,
  lastRunLoading: false,
}));

vi.mock("@/hooks/useFreshnessConfig", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useFreshnessConfig")>();
  return {
    ...real,
    useFreshnessConfig: () => ({
      data: mockHookState.config,
      isLoading: mockHookState.configLoading,
      error: mockHookState.configError,
      refetch: mockRefetch,
    }),
    useUpdateFreshnessConfig: () => ({
      mutate: mockMutate,
      isPending: mockHookState.updateIsPending,
    }),
    useLastRetentionSweep: () => ({
      data: mockHookState.lastRun,
      isLoading: mockHookState.lastRunLoading,
    }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import { RetentionPanel } from "../components/settings/RetentionPanel";

const DEFAULTS: FreshnessConfigShape = {
  categoryWeights: { api: 1.0, schema: 0.9, doc: 0.6, other: 0.5, config: 0.4, infra: 0.3, test: 0.1 },
  relevanceThreshold: 0.4,
  driftingMaxDays: 30,
  noLLMMode: false,
  retainRepoChangeEventDays: 365,
  retainTrailEventDays: 365,
  retainSourceFetchAuditDays: 90,
  retainMatchDecisionLogDays: null,
};

function configResponse(overrideRetention: Partial<FreshnessConfigResponse["overrides"]> = {}): FreshnessConfigResponse {
  const overrides = {
    categoryWeights: null,
    relevanceThreshold: null,
    driftingMaxDays: null,
    noLLMMode: false,
    retainRepoChangeEventDays: null,
    retainTrailEventDays: null,
    retainSourceFetchAuditDays: null,
    retainMatchDecisionLogDays: null,
    ...overrideRetention,
  };
  const resolved = { ...DEFAULTS };
  if (typeof overrides.retainRepoChangeEventDays === "number") {
    resolved.retainRepoChangeEventDays = overrides.retainRepoChangeEventDays;
  }
  if (typeof overrides.retainTrailEventDays === "number") {
    resolved.retainTrailEventDays = overrides.retainTrailEventDays;
  }
  if (typeof overrides.retainSourceFetchAuditDays === "number") {
    resolved.retainSourceFetchAuditDays = overrides.retainSourceFetchAuditDays;
  }
  if (typeof overrides.retainMatchDecisionLogDays === "number") {
    resolved.retainMatchDecisionLogDays = overrides.retainMatchDecisionLogDays;
  }
  return { defaults: DEFAULTS, overrides, resolved };
}

describe("RetentionPanel — loading state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.config = undefined;
    mockHookState.configLoading = true;
    mockHookState.configError = undefined;
    mockHookState.lastRun = undefined;
    mockHookState.lastRunLoading = false;
  });

  it("renders the spinner only on initial config load", () => {
    const { container } = render(<RetentionPanel />);
    expect(screen.getByText("Data retention")).toBeInTheDocument();
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });
});

describe("RetentionPanel — error state (the bc47ff4 fix)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.config = undefined;
    mockHookState.configLoading = false;
    mockHookState.configError = new Error("Route GET:/api/v1/settings/freshness-config not found");
    mockHookState.updateIsPending = false;
  });

  it("does NOT render a forever-spinner", () => {
    const { container } = render(<RetentionPanel />);
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
  });

  it("surfaces error message + retry button + the server-side default copy", () => {
    render(<RetentionPanel />);
    expect(screen.getByText(/Route GET:\/api\/v1\/settings\/freshness-config not found/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    // Reassuring copy that retention is still happening server-side.
    expect(screen.getByText(/Default TTLs are still applied/i)).toBeInTheDocument();
    expect(screen.getByText(/RepoChangeEvent: 365d/)).toBeInTheDocument();
  });

  it("Retry click invokes refetch", () => {
    render(<RetentionPanel />);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

describe("RetentionPanel — loaded state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.config = configResponse();
    mockHookState.configLoading = false;
    mockHookState.configError = undefined;
    mockHookState.updateIsPending = false;
    mockHookState.lastRun = undefined;
    mockHookState.lastRunLoading = false;
  });

  it("renders all four retention rows with the documented labels", () => {
    render(<RetentionPanel />);
    for (const label of ["Code change events", "PR trails", "Source-fetch audit", "Match decision log"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("renders the schedule callout pointing at 03:00 UTC", () => {
    render(<RetentionPanel />);
    expect(screen.getByText(/Reaper runs nightly at 03:00 UTC/)).toBeInTheDocument();
  });

  it("an explicit override (Int) is reflected on the input value", () => {
    mockHookState.config = configResponse({ retainRepoChangeEventDays: 30 });
    render(<RetentionPanel />);
    // The retention rows have a number input each; find the one carrying 30.
    const inputs = screen.getAllByRole("spinbutton");
    const values = inputs.map((i) => (i as HTMLInputElement).value);
    expect(values).toContain("30");
  });

  it("MatchDecisionLog default 'indefinite' renders as an empty input with placeholder ∞", () => {
    render(<RetentionPanel />);
    const inputs = screen.getAllByRole("spinbutton") as HTMLInputElement[];
    // The MatchDecisionLog row is the 4th. Its default is null → empty value,
    // placeholder "∞".
    const matchDecisionInput = inputs[3]!;
    expect(matchDecisionInput.value).toBe("");
    expect(matchDecisionInput.placeholder).toBe("∞");
  });

  it("typing a positive integer in a row triggers a mutation with that field", async () => {
    render(<RetentionPanel />);
    const inputs = screen.getAllByRole("spinbutton") as HTMLInputElement[];
    fireEvent.change(inputs[0]!, { target: { value: "60" } });
    await waitFor(() => {
      expect(mockMutate).toHaveBeenCalledWith({ retainRepoChangeEventDays: 60 }, expect.any(Object));
    });
  });

  it("clearing the MatchDecisionLog row reverts to default (null) — sends null", async () => {
    mockHookState.config = configResponse({ retainMatchDecisionLogDays: 90 });
    render(<RetentionPanel />);
    const inputs = screen.getAllByRole("spinbutton") as HTMLInputElement[];
    fireEvent.change(inputs[3]!, { target: { value: "" } });
    await waitFor(() => {
      expect(mockMutate).toHaveBeenCalledWith({ retainMatchDecisionLogDays: null }, expect.any(Object));
    });
  });
});

describe("RetentionPanel — Last sweep subsection (P3.B.7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.config = configResponse();
    mockHookState.configLoading = false;
    mockHookState.configError = undefined;
    mockHookState.updateIsPending = false;
  });

  it("loading: shows a 'Loading last sweep…' line", () => {
    mockHookState.lastRun = undefined;
    mockHookState.lastRunLoading = true;
    render(<RetentionPanel />);
    expect(screen.getByText(/Loading last sweep/i)).toBeInTheDocument();
  });

  it("never run: shows the 'No sweeps yet' copy", () => {
    mockHookState.lastRun = null;
    mockHookState.lastRunLoading = false;
    render(<RetentionPanel />);
    expect(screen.getByText(/No sweeps yet/i)).toBeInTheDocument();
    expect(screen.getByText(/first run at 03:00 UTC tonight/i)).toBeInTheDocument();
  });

  it("success with no deletions: 'no rows deleted' summary, no per-table list", () => {
    mockHookState.lastRun = {
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 200,
      repoChangeEventDeleted: 0,
      trailEventDeleted: 0,
      sourceFetchAuditDeleted: 0,
      matchDecisionLogDeleted: 0,
      errorMessage: null,
    };
    render(<RetentionPanel />);
    expect(screen.getByText(/no rows deleted/)).toBeInTheDocument();
    expect(screen.queryByText(/Code change events:/)).not.toBeInTheDocument();
  });

  it("success with deletions: shows total + only non-zero per-table rows", () => {
    mockHookState.lastRun = {
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 1234,
      repoChangeEventDeleted: 100,
      trailEventDeleted: 0,
      sourceFetchAuditDeleted: 42,
      matchDecisionLogDeleted: 0,
      errorMessage: null,
    };
    render(<RetentionPanel />);
    expect(screen.getByText(/142 rows deleted/)).toBeInTheDocument();
    expect(screen.getByText(/Code change events:/)).toBeInTheDocument();
    expect(screen.getByText(/Source-fetch audit:/)).toBeInTheDocument();
    // Zero rows are not rendered as sub-bullets.
    expect(screen.queryByText(/PR trails:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Match decision log:/)).not.toBeInTheDocument();
  });

  it("failed: shows 'Failed' pill + errorMessage in monospace, no rows-deleted line", () => {
    mockHookState.lastRun = {
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 50,
      repoChangeEventDeleted: 0,
      trailEventDeleted: 0,
      sourceFetchAuditDeleted: 0,
      matchDecisionLogDeleted: 0,
      errorMessage: "Postgres timeout",
    };
    render(<RetentionPanel />);
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Postgres timeout")).toBeInTheDocument();
    expect(screen.queryByText(/rows deleted/)).not.toBeInTheDocument();
  });

  it("singular 'row' when total deleted = 1", () => {
    mockHookState.lastRun = {
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 200,
      repoChangeEventDeleted: 1,
      trailEventDeleted: 0,
      sourceFetchAuditDeleted: 0,
      matchDecisionLogDeleted: 0,
      errorMessage: null,
    };
    render(<RetentionPanel />);
    expect(screen.getByText(/1 row deleted/)).toBeInTheDocument();
  });
});
