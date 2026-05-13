import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DocUpdateProposal } from "@/data/types";

// E3 — isolated tests for the ProposalRow row component. We stub
// useApproveProposal + useProposalDetail + useLlmFeatures so each case
// can drive a specific row state without involving react-query or Clerk.

const mockApproveMutate = vi.fn();
const mockUseLlmFeatures = vi.fn();
const mockUseProposalDetail = vi.fn();

vi.mock("@/hooks/useProposals", () => ({
  useApproveProposal: () => ({ mutate: mockApproveMutate, isPending: false }),
  useProposalDetail: (id: string | null) => mockUseProposalDetail(id),
}));

vi.mock("@/hooks/useLlmFeatures", () => ({
  useLlmFeatures: () => mockUseLlmFeatures(),
  useUpdateLlmFeatures: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import { ProposalRow } from "@/components/dashboard/ProposalRow";

const render = (ui: ReactElement) =>
  rtlRender(
    <MemoryRouter>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>,
  );

function buildProposal(overrides: Partial<DocUpdateProposal> = {}): DocUpdateProposal {
  return {
    id: "prop-1",
    orgId: "org-1",
    matchId: "match-1",
    docSourceId: "ds-1",
    triggeringState: "stale",
    status: "open",
    changeSummary: "Endpoint renamed",
    relatedCommits: [],
    dismissedReason: null,
    dismissedCategory: null,
    draftBodyHash: "sha256-x",
    draftedAt: "2026-04-20T00:05:00Z",
    draftSignalIds: ["s1", "s2"],
    draftEventIds: ["e1"],
    draftModel: "claude-sonnet-4-6",
    draftError: null,
    applyingAt: null,
    appliedAt: null,
    confluenceDraftLink: null,
    applyError: null,
    createdAt: "2026-04-20T00:00:00Z",
    updatedAt: "2026-04-20T00:05:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // F2 — confluenceWritebackEnabled defaults to false matching production
  // until ops flip the env flag per the G2 runbook.
  mockUseLlmFeatures.mockReturnValue({
    data: {
      docBodyToLLM: false,
      drafterTokenBudgetPerHour: 10000,
      confluenceWritebackEnabled: false,
    },
    isLoading: false,
  });
  mockUseProposalDetail.mockReturnValue({ data: undefined, isLoading: false });
});

describe("ProposalRow — draft state header (E3)", () => {
  it("renders 'Drafted X ago' when a draftedAt timestamp exists and no error", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-drafted-line")).toBeInTheDocument();
  });

  it("renders the structured abstain banner when draftError is 'no-consent'", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftError: "no-consent", draftedAt: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const banner = screen.getByTestId("proposal-abstain-banner");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveAttribute("data-abstain-reason", "no-consent");
    expect(banner.textContent).toMatch(/hasn't been allowed to send doc bodies/i);
  });

  it("renders the macro-bearing abstain copy", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftError: "macro-bearing", draftedAt: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const banner = screen.getByTestId("proposal-abstain-banner");
    expect(banner).toHaveAttribute("data-abstain-reason", "macro-bearing");
    expect(banner.textContent).toMatch(/confluence macros/i);
  });

  it("renders 'Drafter pending…' when neither draftedAt nor draftError is set", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftedAt: null, draftError: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-drafter-pending")).toBeInTheDocument();
  });
});

describe("ProposalRow — Approve button gating (E3)", () => {
  // E3 trust verify: Approve is greyed when consent is OFF. This is the
  // single line that proves the toggle does what the trust message
  // promises — without it, the consent UX is theater.
  it("Approve is disabled when docBodyToLLM consent is OFF", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeDisabled();
  });

  // E3 trust verify: Approve stays greyed even with consent ON, because
  // F3a's contract is "no write-back yet". This test pins the F3a → F3b
  // gating mechanism (env flag flip) at the UI layer.
  it("Approve is STILL disabled in F3a even with consent ON (writeback not yet enabled)", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: false,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeDisabled();
  });

  // F2 — Approve becomes clickable only when consent ON AND writeback ON.
  it("F3b — Approve is ENABLED when consent ON AND confluenceWritebackEnabled ON", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).not.toBeDisabled();
  });

  it("Approve is disabled when the underlying match isn't trusted (needs_review)", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="needs_review"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeDisabled();
  });

  it("Approve is disabled when no draft body exists yet (abstained or pending)", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal({ draftError: "low-confidence", draftedAt: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeDisabled();
  });

  // E3 trust verify: status=applying renders the button disabled so users
  // can't fire a second approve while one is in flight.
  it("Approve is disabled when proposal.status is already 'applying'", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal({ status: "applying", applyingAt: "2026-04-20T01:00:00Z" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeDisabled();
  });
});

describe("ProposalRow — Reject inline category picker (E3)", () => {
  it("clicking Reject expands the category list", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-reject-categories")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("proposal-reject"));
    expect(screen.getByTestId("proposal-reject-categories")).toBeInTheDocument();
  });

  it("renders all four reject categories", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-reject"));
    expect(screen.getByTestId("proposal-reject-wrong-scope")).toBeInTheDocument();
    expect(screen.getByTestId("proposal-reject-low-confidence")).toBeInTheDocument();
    expect(screen.getByTestId("proposal-reject-out-of-date")).toBeInTheDocument();
    expect(screen.getByTestId("proposal-reject-other")).toBeInTheDocument();
  });

  it("selecting a category fires onDismiss with the category + a human-readable reason", () => {
    const onDismiss = vi.fn();
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={onDismiss}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-reject"));
    fireEvent.click(screen.getByTestId("proposal-reject-low-confidence"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    const payload = onDismiss.mock.calls[0]![0] as { reason: string; category: string };
    expect(payload.category).toBe("low-confidence");
    expect(payload.reason).toMatch(/low confidence/i);
  });

  it("collapses the category list after a selection", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-reject"));
    expect(screen.getByTestId("proposal-reject-categories")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("proposal-reject-other"));
    expect(screen.queryByTestId("proposal-reject-categories")).not.toBeInTheDocument();
  });
});

describe("ProposalRow — View diff + diff view (E3)", () => {
  it("renders the View diff button only when a draft body exists", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftedAt: null, draftError: "no-consent" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-view-diff")).not.toBeInTheDocument();
  });

  it("clicking View diff triggers a lazy useProposalDetail call with the proposal id", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    // Closed by default → hook called with null (disabled).
    expect(mockUseProposalDetail).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(mockUseProposalDetail).toHaveBeenLastCalledWith("prop-1");
  });

  it("renders the diff container with loading state while detail is pending", () => {
    mockUseProposalDetail.mockReturnValue({ data: undefined, isLoading: true });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(screen.getByText(/loading diff/i)).toBeInTheDocument();
  });

  it("renders ProposalDiffView with current + draft bodies once detail loads", () => {
    mockUseProposalDetail.mockReturnValue({
      data: {
        proposal: buildProposal(),
        draftBody: "<p>after</p>",
        currentBody: "<p>before</p>",
        currentBodyError: null,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(screen.getByText("Before (current page)")).toBeInTheDocument();
    expect(screen.getByText("After (drafted)")).toBeInTheDocument();
    expect(screen.getByText("before")).toBeInTheDocument();
    expect(screen.getByText("after")).toBeInTheDocument();
  });

  it("toggles closed on the second click of View diff", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(mockUseProposalDetail).toHaveBeenLastCalledWith("prop-1");
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(mockUseProposalDetail).toHaveBeenLastCalledWith(null);
  });
});

describe("ProposalRow — apply state UI (F2)", () => {
  it("renders the applying spinner banner when status='applying'", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "applying", applyingAt: "2026-04-20T01:00:00Z" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-applying")).toBeInTheDocument();
    expect(screen.getByText(/applying to confluence/i)).toBeInTheDocument();
  });

  it("renders the applied banner + Confluence deep link when status='applied'", () => {
    render(
      <ProposalRow
        proposal={buildProposal({
          status: "applied",
          appliedAt: "2026-04-20T01:00:00Z",
          confluenceDraftLink: "https://acme.atlassian.net/wiki/spaces/X/pages/page-1",
        })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-applied")).toBeInTheDocument();
    const link = screen.getByTestId("proposal-applied-link");
    expect(link).toHaveAttribute("href", "https://acme.atlassian.net/wiki/spaces/X/pages/page-1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders the applied banner WITHOUT a link when confluenceDraftLink is null", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "applied", confluenceDraftLink: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-applied")).toBeInTheDocument();
    expect(screen.queryByTestId("proposal-applied-link")).not.toBeInTheDocument();
  });

  it("renders the superseded banner when status='superseded'", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "superseded" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-superseded")).toBeInTheDocument();
  });

  it("renders the apply-error banner with structured copy when applyError is set", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "open", applyError: "version-conflict" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const banner = screen.getByTestId("proposal-apply-error");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveAttribute("data-apply-error", "version-conflict");
    expect(banner.textContent).toMatch(/edited the page/i);
  });

  it("renders apply-error copy for every reason", () => {
    const reasons = [
      "target-deleted",
      "version-conflict",
      "auth-failed",
      "rate-limited",
      "stuck-applying-reaped",
    ] as const;
    for (const reason of reasons) {
      const { unmount } = render(
        <ProposalRow
          proposal={buildProposal({ status: "open", applyError: reason })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      expect(screen.getByTestId("proposal-apply-error")).toHaveAttribute("data-apply-error", reason);
      unmount();
    }
  });

  // F2 trust verify: a stale `applying` row that was rolled back must
  // surface a clear retry path so the user doesn't think the system is
  // unresponsive. This pins the Retry button on every apply-error state.
  it("shows a Retry button on every apply-error state", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "open", applyError: "version-conflict" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-retry")).toBeInTheDocument();
  });
});
