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
    const toggle = screen.getByRole("switch");
    expect(toggle).toHaveAttribute("data-state", "checked");
  });

  it("renders the hourly drafting budget with locale-formatted number", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 25000 };
    render(<ConfluenceAiDraftsSection />);
    // toLocaleString varies by env; assert the digit groups exist either as
    // "25,000" (en-US) or "25 000" (some locales).
    expect(screen.getByText(/25[,\s]000/)).toBeInTheDocument();
    expect(screen.getByText(/tokens/i)).toBeInTheDocument();
  });

  it("flipping the toggle calls update with docBodyToLLM=true", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: true });
  });

  it("flipping the toggle OFF calls update with docBodyToLLM=false", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: false });
  });

  it("does NOT include drafterTokenBudgetPerHour in the toggle update — partial update only", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    const payload = mockMutate.mock.calls[0]![0];
    expect(payload).not.toHaveProperty("drafterTokenBudgetPerHour");
  });

  it("shows a spinner while loading and no toggle yet", () => {
    mockHookState.isLoading = true;
    render(<ConfluenceAiDraftsSection />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("disables the toggle while a mutation is pending (prevents rapid-fire double clicks)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    mockHookState.updateIsPending = true;
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch");
    expect(toggle).toBeDisabled();
  });

  it("fires a toast on mutation error (operator awareness)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    // Make mutate invoke its onError callback synchronously.
    mockMutate.mockImplementation((_payload: unknown, opts?: { onError?: () => void }) => {
      opts?.onError?.();
    });
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    expect(mockToast).toHaveBeenCalledTimes(1);
    const callArg = mockToast.mock.calls[0]![0] as { title: string; variant?: string };
    expect(callArg.title).toMatch(/failed/i);
    expect(callArg.variant).toBe("destructive");
  });
});
