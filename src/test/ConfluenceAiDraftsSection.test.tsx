import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { LlmFeaturesShape } from "@/hooks/useLlmFeatures";

// D1 — isolated RTL test for the AI-drafted suggestions consent section.
// We stub the data hook + mutation hook so each case can drive loading /
// loaded / error states without touching react-query or Clerk.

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

import { ConfluenceAiDraftsSection } from "../components/settings/ConfluenceAiDraftsSection";

beforeEach(() => {
  vi.clearAllMocks();
  mockHookState.data = undefined;
  mockHookState.isLoading = false;
  mockHookState.updateIsPending = false;
});

describe("ConfluenceAiDraftsSection (D1)", () => {
  // D1 trust verify: the copy explicitly names the data class AND the
  // recipient. This is a brand-promise check — folding into noLLMMode
  // would mean the user never sees these words for a new outbound class.
  it("renders explicit consent copy: 'doc body' and 'Anthropic Claude'", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const root = screen.getByText("AI-drafted update suggestions").parentElement!;
    expect(root.textContent).toContain("doc body");
    expect(root.textContent).toContain("Anthropic Claude");
  });

  it("renders the toggle in OFF state when docBodyToLLM=false", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", {
      name: /allow doc bodies to be sent/i,
    });
    expect(toggle).toHaveAttribute("data-state", "unchecked");
  });

  it("renders the toggle in ON state when docBodyToLLM=true", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    expect(toggle).toHaveAttribute("data-state", "checked");
  });

  // Win #23 — budget is now an editable input. When not unlimited, it
  // shows the current value. When >= the unlimited sentinel, the input
  // is empty and disabled with placeholder "Unlimited".
  it("renders the hourly drafting budget as an editable input", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 25000 };
    render(<ConfluenceAiDraftsSection />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    expect(input.value).toBe("25000");
    expect(input).not.toBeDisabled();
  });

  it("Win #23 — when budget >= sentinel, the Unlimited switch is ON and the input is disabled", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 2_000_000_000 };
    render(<ConfluenceAiDraftsSection />);
    const unlimited = screen.getByTestId("drafter-budget-unlimited");
    expect(unlimited).toHaveAttribute("data-state", "checked");
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    expect(input).toBeDisabled();
    expect(input.placeholder).toBe("Unlimited");
  });

  it("Win #23 — flipping Unlimited ON sends the sentinel value", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    fireEvent.click(screen.getByTestId("drafter-budget-unlimited"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterTokenBudgetPerHour: 2_000_000_000 });
  });

  it("Win #23 — flipping Unlimited OFF reverts to the prior numeric value", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 2_000_000_000 };
    render(<ConfluenceAiDraftsSection />);
    fireEvent.click(screen.getByTestId("drafter-budget-unlimited"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const payload = mockMutate.mock.calls[0]![0] as { drafterTokenBudgetPerHour: number };
    expect(payload.drafterTokenBudgetPerHour).toBeLessThan(2_000_000_000);
    expect(payload.drafterTokenBudgetPerHour).toBeGreaterThanOrEqual(100);
  });

  it("Win #23 — editing the input and blurring sends drafterTokenBudgetPerHour", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const input = screen.getByTestId("drafter-budget-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "50000" } });
    fireEvent.blur(input);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ drafterTokenBudgetPerHour: 50000 });
  });

  it("flipping the toggle calls update with docBodyToLLM=true", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    fireEvent.click(toggle);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: true });
  });

  it("flipping the toggle OFF calls update with docBodyToLLM=false", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    fireEvent.click(toggle);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: false });
  });

  it("does NOT include drafterTokenBudgetPerHour in the toggle update — partial update only", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    fireEvent.click(toggle);
    const payload = mockMutate.mock.calls[0]![0];
    expect(payload).not.toHaveProperty("drafterTokenBudgetPerHour");
  });

  it("shows a spinner while loading and no docBodyToLLM toggle yet", () => {
    mockHookState.isLoading = true;
    render(<ConfluenceAiDraftsSection />);
    expect(
      screen.queryByRole("switch", { name: /allow doc bodies to be sent/i }),
    ).not.toBeInTheDocument();
  });

  it("disables the toggle while a mutation is pending (prevents rapid-fire double clicks)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    mockHookState.updateIsPending = true;
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    expect(toggle).toBeDisabled();
  });

  it("fires a toast on mutation error (operator awareness)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    // Make mutate invoke its onError callback synchronously.
    mockMutate.mockImplementation((_payload: unknown, opts?: { onError?: () => void }) => {
      opts?.onError?.();
    });
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /allow doc bodies to be sent/i });
    fireEvent.click(toggle);
    expect(mockToast).toHaveBeenCalledTimes(1);
    const callArg = mockToast.mock.calls[0]![0] as { title: string; variant?: string };
    expect(callArg.title).toMatch(/failed/i);
    expect(callArg.variant).toBe("destructive");
  });
});
