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

// S2.5 — section is Owner-only. Default to Owner so the original D1
// tests (Switch interaction) continue to work. S2.5 sub-suite below
// overrides for Approver / Viewer.
const mockUseMe = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useMe", () => ({
  useMe: () => mockUseMe(),
}));

import { ConfluenceAiDraftsSection } from "../components/settings/ConfluenceAiDraftsSection";

beforeEach(() => {
  vi.clearAllMocks();
  mockHookState.data = undefined;
  mockHookState.isLoading = false;
  mockHookState.updateIsPending = false;
  mockUseMe.mockReturnValue({
    data: { membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" } },
  });
});

describe("ConfluenceAiDraftsSection (D1)", () => {
  // Trust verify: the copy explicitly names the data class (page content)
  // AND the brand promises (no auto-publish, human review required).
  // Vendor name intentionally NOT surfaced in user-facing copy.
  it("renders explicit consent copy: page content + no-auto-publish + human-review promises", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const root = screen.getByText("AI-drafted update suggestions").parentElement!;
    expect(root.textContent).toMatch(/page content/i);
    expect(root.textContent).toMatch(/human review/i);
    expect(root.textContent).toMatch(/never publishes/i);
  });

  it("renders the toggle in OFF state when docBodyToLLM=false", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", {
      name: /page content to be used for AI/i,
    });
    expect(toggle).toHaveAttribute("data-state", "unchecked");
  });

  it("renders the toggle in ON state when docBodyToLLM=true", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    expect(toggle).toHaveAttribute("data-state", "checked");
  });

  // Win #23 — budget controls moved to DrafterBudgetPanel (own Advanced
  // section). This section no longer renders the input. Sanity-check it.
  it("Win #23 — does NOT render the drafter-budget-input here (moved to Advanced)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    expect(screen.queryByTestId("drafter-budget-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("drafter-budget-unlimited")).not.toBeInTheDocument();
  });

  it("flipping the toggle calls update with docBodyToLLM=true", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    fireEvent.click(toggle);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: true });
  });

  it("flipping the toggle OFF calls update with docBodyToLLM=false", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    fireEvent.click(toggle);
    expect(mockMutate.mock.calls[0]![0]).toEqual({ docBodyToLLM: false });
  });

  it("does NOT include drafterTokenBudgetPerHour in the toggle update — partial update only", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    fireEvent.click(toggle);
    const payload = mockMutate.mock.calls[0]![0];
    expect(payload).not.toHaveProperty("drafterTokenBudgetPerHour");
  });

  it("shows a spinner while loading and no docBodyToLLM toggle yet", () => {
    mockHookState.isLoading = true;
    render(<ConfluenceAiDraftsSection />);
    expect(
      screen.queryByRole("switch", { name: /page content to be used for AI/i }),
    ).not.toBeInTheDocument();
  });

  it("disables the toggle while a mutation is pending (prevents rapid-fire double clicks)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    mockHookState.updateIsPending = true;
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    expect(toggle).toBeDisabled();
  });

  it("fires a toast on mutation error (operator awareness)", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    // Make mutate invoke its onError callback synchronously.
    mockMutate.mockImplementation((_payload: unknown, opts?: { onError?: () => void }) => {
      opts?.onError?.();
    });
    render(<ConfluenceAiDraftsSection />);
    const toggle = screen.getByRole("switch", { name: /page content to be used for AI/i });
    fireEvent.click(toggle);
    expect(mockToast).toHaveBeenCalledTimes(1);
    const callArg = mockToast.mock.calls[0]![0] as { title: string; variant?: string };
    expect(callArg.title).toMatch(/failed/i);
    expect(callArg.variant).toBe("destructive");
  });
});

describe("ConfluenceAiDraftsSection — S2.5 Owner gating", () => {
  it("Approver sees the read-only chip, not the toggle", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    mockUseMe.mockReturnValue({
      data: { membership: { role: "Approver", joinedAt: "2026-01-01T00:00:00Z" } },
    });
    render(<ConfluenceAiDraftsSection />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    const chip = screen.getByTestId("ai-drafts-readonly");
    expect(chip).toHaveTextContent("On");
  });

  it("Viewer sees the read-only chip with current state", () => {
    mockHookState.data = { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 };
    mockUseMe.mockReturnValue({
      data: { membership: { role: "Viewer", joinedAt: "2026-01-01T00:00:00Z" } },
    });
    render(<ConfluenceAiDraftsSection />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    const chip = screen.getByTestId("ai-drafts-readonly");
    expect(chip).toHaveTextContent("Off");
  });

  it("orphan user (no membership) also lands on the read-only path", () => {
    mockHookState.data = { docBodyToLLM: true, drafterTokenBudgetPerHour: 10000 };
    mockUseMe.mockReturnValue({ data: { membership: undefined } });
    render(<ConfluenceAiDraftsSection />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByTestId("ai-drafts-readonly")).toBeInTheDocument();
  });
});
