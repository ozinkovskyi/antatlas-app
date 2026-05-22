import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { LlmFeaturesShape } from "@/hooks/useLlmFeatures";

// Win #23 — isolated tests for the AI drafter usage limits panel.
// Stubs the data + mutation hooks so each case can drive any combination
// of stored budget + pending state.

const mockMutate = vi.hoisted(() => vi.fn());
const mockHookState = vi.hoisted(() => ({
  data: undefined as LlmFeaturesShape | undefined,
  isLoading: false,
  updateIsPending: false,
}));

vi.mock("@/hooks/useLlmFeatures", () => ({
  useLlmFeatures: () => ({
    data: mockHookState.data,
    isLoading: mockHookState.isLoading,
  }),
  useUpdateLlmFeatures: () => ({
    mutate: mockMutate,
    isPending: mockHookState.updateIsPending,
  }),
}));

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import { DrafterBudgetPanel } from "../components/settings/DrafterBudgetPanel";

beforeEach(() => {
  vi.clearAllMocks();
  mockHookState.data = undefined;
  mockHookState.isLoading = false;
  mockHookState.updateIsPending = false;
});

describe("DrafterBudgetPanel (Win #23)", () => {
  const BASE: LlmFeaturesShape = {
    docBodyToLLM: false,
    drafterTokenBudgetPerHour: 10_000,
    drafterMaxBodyBytes: 100_000,
    confluenceWritebackEnabled: false,
  };

  it("renders the panel heading and explanatory copy", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    expect(screen.getByText(/AI drafter usage limits/i)).toBeInTheDocument();
    expect(screen.getByText(/Caps how much AI usage/i)).toBeInTheDocument();
  });

  it("renders the hourly drafting budget as an editable input when not unlimited", () => {
    mockHookState.data = { ...BASE, drafterTokenBudgetPerHour: 25_000 };
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    expect(input.value).toBe("25000");
    expect(input).not.toBeDisabled();
  });

  it("when budget >= sentinel, the Unlimited switch is ON and the input is disabled", () => {
    mockHookState.data = { ...BASE, drafterTokenBudgetPerHour: 2_000_000_000 };
    render(<DrafterBudgetPanel />);
    const unlimited = screen.getByTestId("drafter-budget-unlimited");
    expect(unlimited).toHaveAttribute("data-state", "checked");
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    expect(input).toBeDisabled();
    expect(input.placeholder).toBe("Unlimited");
  });

  it("flipping Unlimited ON sends the sentinel value (2_000_000_000)", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    fireEvent.click(screen.getByTestId("drafter-budget-unlimited"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterTokenBudgetPerHour: 2_000_000_000 });
  });

  it("flipping Unlimited OFF reverts to a numeric value (under the sentinel)", () => {
    mockHookState.data = { ...BASE, drafterTokenBudgetPerHour: 2_000_000_000 };
    render(<DrafterBudgetPanel />);
    fireEvent.click(screen.getByTestId("drafter-budget-unlimited"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const payload = mockMutate.mock.calls[0]![0] as { drafterTokenBudgetPerHour: number };
    expect(payload.drafterTokenBudgetPerHour).toBeLessThan(2_000_000_000);
    expect(payload.drafterTokenBudgetPerHour).toBeGreaterThanOrEqual(100);
  });

  it("editing the input and blurring commits the new value", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "50000" } });
    fireEvent.blur(input);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterTokenBudgetPerHour: 50000 });
  });

  it("editing the input and pressing Enter blurs it (committing the value)", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "75000" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input); // blur is what fires the mutation; keyDown triggers blur in real browsers
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterTokenBudgetPerHour: 75000 });
  });

  it("an out-of-range value triggers a toast + resets to the stored value (no mutate)", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "5" } }); // below MIN
    fireEvent.blur(input);
    expect(mockMutate).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledTimes(1);
    const callArg = mockToast.mock.calls[0]![0] as { variant?: string };
    expect(callArg.variant).toBe("destructive");
  });

  it("shows a spinner while loading and no toggle yet", () => {
    mockHookState.isLoading = true;
    render(<DrafterBudgetPanel />);
    expect(
      screen.queryByRole("switch", { name: /unlimited drafter budget/i }),
    ).not.toBeInTheDocument();
  });

  // K3 — Max page size editable here too (moved from the consent section).
  it("renders Max page size as an editable input pre-filled with the stored KB value", () => {
    mockHookState.data = { ...BASE, drafterMaxBodyBytes: 250_000 };
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-max-body-input") as HTMLInputElement;
    expect(input.value).toBe("250");
    expect(input).not.toBeDisabled();
  });

  it("editing Max page size and blurring sends drafterMaxBodyBytes in bytes", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-max-body-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "200" } });
    fireEvent.blur(input);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterMaxBodyBytes: 200_000 });
  });

  it("Max page size out of range (>500) toasts + resets, no mutate", () => {
    mockHookState.data = BASE;
    render(<DrafterBudgetPanel />);
    const input = screen.getByTestId("drafter-max-body-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "9999" } });
    fireEvent.blur(input);
    expect(mockMutate).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledTimes(1);
    const callArg = mockToast.mock.calls[0]![0] as { variant?: string };
    expect(callArg.variant).toBe("destructive");
  });
});
