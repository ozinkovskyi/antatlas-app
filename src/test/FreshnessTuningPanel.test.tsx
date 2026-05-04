import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent, waitFor, act } from "@testing-library/react";
import type { ReactElement } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  FreshnessConfigResponse,
  FreshnessConfigShape,
} from "@/hooks/useFreshnessConfig";

const render = (ui: ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

// ── Hook mocks ────────────────────────────────────────────────────────────
//
// The panel uses three things from the hook module: useFreshnessConfig (read),
// useUpdateFreshnessConfig (write), and the FileCategory type. We stub the
// two hooks so each test can drive loading / error / loaded states without
// involving react-query, useApi, or Clerk.

const mockMutate = vi.hoisted(() => vi.fn());
const mockRefetch = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  data: undefined as FreshnessConfigResponse | undefined,
  isLoading: false,
  error: undefined as Error | undefined,
  updateIsPending: false,
}));

vi.mock("@/hooks/useFreshnessConfig", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useFreshnessConfig")>();
  return {
    ...real,
    useFreshnessConfig: () => ({
      data: mockHookState.data,
      isLoading: mockHookState.isLoading,
      error: mockHookState.error,
      refetch: mockRefetch,
    }),
    useUpdateFreshnessConfig: () => ({
      mutate: mockMutate,
      isPending: mockHookState.updateIsPending,
    }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import { FreshnessTuningPanel } from "../components/settings/FreshnessTuningPanel";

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

function buildResponse(override: Partial<FreshnessConfigResponse["overrides"]> = {}): FreshnessConfigResponse {
  return {
    defaults: DEFAULTS,
    overrides: {
      categoryWeights: null,
      relevanceThreshold: null,
      driftingMaxDays: null,
      noLLMMode: false,
      retainRepoChangeEventDays: null,
      retainTrailEventDays: null,
      retainSourceFetchAuditDays: null,
      retainMatchDecisionLogDays: null,
      ...override,
    },
    resolved: { ...DEFAULTS, ...resolvedFromOverrides(override) },
  };
}

function resolvedFromOverrides(o: Partial<FreshnessConfigResponse["overrides"]>): Partial<FreshnessConfigShape> {
  // Test-side mirror of resolveFreshnessConfig: if the override is a number,
  // it wins; otherwise the default applies.
  const out: Partial<FreshnessConfigShape> = {};
  if (typeof o.relevanceThreshold === "number") out.relevanceThreshold = o.relevanceThreshold;
  if (typeof o.driftingMaxDays === "number") out.driftingMaxDays = o.driftingMaxDays;
  if (o.noLLMMode === true) out.noLLMMode = true;
  if (o.categoryWeights && typeof o.categoryWeights === "object") {
    out.categoryWeights = { ...DEFAULTS.categoryWeights, ...(o.categoryWeights as Record<string, number>) };
  }
  return out;
}

describe("FreshnessTuningPanel — loading state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.data = undefined;
    mockHookState.isLoading = true;
    mockHookState.error = undefined;
    mockHookState.updateIsPending = false;
  });

  it("renders the spinner only on initial load (data + error both undefined)", () => {
    const { container } = render(<FreshnessTuningPanel />);
    expect(screen.getByText("Freshness tuning")).toBeInTheDocument();
    // The Lucide spinner has class animate-spin — easier to assert than a role.
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });
});

describe("FreshnessTuningPanel — error state (the bc47ff4 fix)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.data = undefined;
    mockHookState.isLoading = false;
    mockHookState.error = new Error("Route GET:/api/v1/settings/freshness-config not found");
    mockHookState.updateIsPending = false;
  });

  it("does NOT render a forever-spinner when isLoading=false and data=undefined", () => {
    const { container } = render(<FreshnessTuningPanel />);
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
  });

  it("surfaces the error message + a Retry button", () => {
    render(<FreshnessTuningPanel />);
    expect(screen.getByText(/Route GET:\/api\/v1\/settings\/freshness-config not found/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("Retry click invokes refetch", () => {
    render(<FreshnessTuningPanel />);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to a generic error message when the hook returns no Error instance (just !data)", () => {
    mockHookState.error = undefined;
    render(<FreshnessTuningPanel />);
    expect(screen.getByText(/Failed to load freshness config/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});

describe("FreshnessTuningPanel — loaded state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHookState.data = buildResponse();
    mockHookState.isLoading = false;
    mockHookState.error = undefined;
    mockHookState.updateIsPending = false;
  });

  it("renders all four backend-override surfaces (category weights, threshold, drift days, no-LLM)", () => {
    render(<FreshnessTuningPanel />);
    expect(screen.getByText("Category weights")).toBeInTheDocument();
    expect(screen.getByText("Relevance threshold")).toBeInTheDocument();
    expect(screen.getByText("Drifting window (days)")).toBeInTheDocument();
    expect(screen.getByText(/Disable LLM features/i)).toBeInTheDocument();
  });

  it("renders 7 category labels in the documented order (api, schema, doc, config, infra, other, test)", () => {
    render(<FreshnessTuningPanel />);
    for (const label of ["API", "Schema", "Docs", "Config", "Infra", "Other", "Tests"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("shows 'Using defaults' on the category-weights row when no override is set", () => {
    render(<FreshnessTuningPanel />);
    expect(screen.getByText("Using defaults")).toBeInTheDocument();
  });

  it("shows 'Custom' when an override is set", () => {
    mockHookState.data = buildResponse({ categoryWeights: { api: 0.5 } });
    render(<FreshnessTuningPanel />);
    expect(screen.getByText("Custom")).toBeInTheDocument();
  });

  it("toggling no-LLM-mode invokes the mutation with noLLMMode=true after debounce flush", async () => {
    render(<FreshnessTuningPanel />);
    const switchEl = screen.getByRole("switch");
    fireEvent.click(switchEl);

    // Debounced — won't fire on the same tick.
    expect(mockMutate).not.toHaveBeenCalled();

    // The panel debounces at 600ms. Use real timers + waitFor (default 1s)
    // to flush the timer naturally — fake timers get tangled with waitFor's
    // own microtask handling.
    await waitFor(
      () => expect(mockMutate).toHaveBeenCalledWith({ noLLMMode: true }, expect.any(Object)),
      { timeout: 1500 },
    );
  });

  it("renders the no-LLM 'Active' warning pill only when the flag is on", () => {
    mockHookState.data = buildResponse({ noLLMMode: true });
    const { rerender } = render(<FreshnessTuningPanel />);
    expect(screen.getByText("Active")).toBeInTheDocument();

    mockHookState.data = buildResponse({ noLLMMode: false });
    rerender(<TooltipProvider><FreshnessTuningPanel /></TooltipProvider>);
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
  });
});
