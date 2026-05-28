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
const mockMarkUpdatedMutate = vi.fn();
const mockUseLlmFeatures = vi.fn();
const mockUseProposalDetail = vi.fn();
const mockUseMe = vi.fn();

vi.mock("@/hooks/useFreshness", () => ({
  useMarkPageUpdated: () => ({ mutate: mockMarkUpdatedMutate, isPending: false }),
}));

vi.mock("@/hooks/useProposals", () => ({
  useApproveProposal: () => ({ mutate: mockApproveMutate, isPending: false }),
  useProposalDetail: (id: string | null) => mockUseProposalDetail(id),
  useRetryProposalDraft: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useLlmFeatures", () => ({
  useLlmFeatures: () => mockUseLlmFeatures(),
  useUpdateLlmFeatures: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// S2.4 — Approve + Reject are gated on Approver+ role. Default mock to
// Owner so existing E3 tests (which all assume a fully-empowered user)
// continue to pass without per-test plumbing.
vi.mock("@/hooks/useMe", () => ({
  useMe: () => mockUseMe(),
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
    applyErrorDetail: null,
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
  // Default: Owner so the Approve + Reject buttons render. Viewer-gate
  // suite below overrides this.
  mockUseMe.mockReturnValue({
    data: { membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" } },
  });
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
    expect(banner.textContent).toMatch(/hasn't been allowed to use page content/i);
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

  // Win #19 — pending state is now a real loader with elapsed counter
  // (not the old muted "Drafter pending…" text). The list polls 5s while
  // pending, so a Staff Eng can SEE work happening.
  it("renders the generating-loader when neither draftedAt nor draftError is set", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftedAt: null, draftError: null, createdAt: new Date().toISOString() })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const loader = screen.getByTestId("proposal-drafter-loading");
    expect(loader).toBeInTheDocument();
    expect(loader).toHaveAttribute("data-stalled", "false");
    expect(loader.textContent).toMatch(/Generating suggested update/);
  });

  // Win #19 / Win #20 — once the proposal has been pending for >5min, the
  // loader switches to "stalled" mode and surfaces a Retry button that
  // hits POST /api/v1/proposals/:id/retry-draft.
  it("surfaces a Retry button when the pending draft has been alive for > 5min", () => {
    const oldCreatedAt = new Date(Date.now() - 6 * 60_000).toISOString();
    render(
      <ProposalRow
        proposal={buildProposal({ draftedAt: null, draftError: null, createdAt: oldCreatedAt })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const loader = screen.getByTestId("proposal-drafter-loading");
    expect(loader).toHaveAttribute("data-stalled", "true");
    expect(screen.getByTestId("proposal-drafter-retry")).toBeInTheDocument();
  });

  // Win #25 — every abstained proposal surfaces a Retry button so the
  // user can re-enqueue after fixing the underlying cause (raise budget,
  // enable consent, etc.). Endpoint resets draft fields + re-enqueues.
  it("renders the Retry button on the abstain banner (budget-exhausted)", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftError: "budget-exhausted", draftedAt: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const banner = screen.getByTestId("proposal-abstain-banner");
    expect(banner).toHaveAttribute("data-abstain-reason", "budget-exhausted");
    expect(screen.getByTestId("proposal-drafter-retry")).toBeInTheDocument();
  });

  it("renders the Retry button on the abstain banner for any draftError", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ draftError: "invalid-output", draftedAt: null })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-drafter-retry")).toBeInTheDocument();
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

  // 2026-05-22 — clicking Approve also fires Mark-Updated for the
  // page so the freshness chip flips to Fresh immediately instead of
  // waiting for the writeback worker's lastUpdatedAt bump (~5-10s).
  it("clicking Approve also fires markUpdated for the proposal's page", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    mockUseProposalDetail.mockReturnValue({
      data: { targetMeta: { pageStatus: "current", hasExistingDraft: false } },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        pageId="page-abc-123"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );

    fireEvent.click(screen.getByTestId("proposal-approve"));

    expect(mockApproveMutate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "prop-1" }),
      expect.any(Object),
    );
    expect(mockMarkUpdatedMutate).toHaveBeenCalledWith("page-abc-123");
  });

  // Win #29 — clicking Approve closes the sidebar via the onApproved
  // callback. Threaded from FreshnessPage → DetailPanel → ProposalRow.
  it("clicking Approve calls onApproved (closes the sidebar)", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    mockUseProposalDetail.mockReturnValue({
      data: { targetMeta: { pageStatus: "current", hasExistingDraft: false } },
      isLoading: false,
    });
    const onApproved = vi.fn();
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        pageId="page-abc-123"
        onDismiss={vi.fn()}
        onApproved={onApproved}
        pending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-approve"));
    expect(onApproved).toHaveBeenCalledTimes(1);
  });

  it("clicking Approve does NOT fire markUpdated when pageId is undefined (spec-only matches)", () => {
    mockUseLlmFeatures.mockReturnValue({
      data: {
        docBodyToLLM: true,
        drafterTokenBudgetPerHour: 10000,
        confluenceWritebackEnabled: true,
      },
      isLoading: false,
    });
    mockUseProposalDetail.mockReturnValue({
      data: { targetMeta: { pageStatus: "current", hasExistingDraft: false } },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        // pageId omitted
        onDismiss={vi.fn()}
        pending={false}
      />,
    );

    fireEvent.click(screen.getByTestId("proposal-approve"));

    expect(mockApproveMutate).toHaveBeenCalled();
    expect(mockMarkUpdatedMutate).not.toHaveBeenCalled();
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

  // B2 — useProposalDetail now fires eagerly for OPEN proposals so the
  // target-state chip can render before the user expands the diff.
  // (Previously it was lazy, gated on `diffOpen`.) When the user later
  // clicks View diff the same query key is reused via TanStack Query.
  it("fires useProposalDetail eagerly for OPEN proposals (target-state chip needs it)", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "open" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    // Open proposal → hook called immediately with the id, no need to
    // wait for the user to click View diff.
    expect(mockUseProposalDetail).toHaveBeenCalledWith("prop-1");
  });

  it("does NOT fire useProposalDetail for non-open proposals", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ status: "applied" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    // Non-open → no Approve to gate → no target-state needed → fetch
    // suppressed to save a Confluence round-trip.
    expect(mockUseProposalDetail).toHaveBeenCalledWith(null);
    expect(mockUseProposalDetail).not.toHaveBeenCalledWith("prop-1");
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

  // B2 — clicking View diff toggles the diff PANEL's visibility, but
  // the underlying useProposalDetail fetch stays open for open
  // proposals (chip data source). The second click only hides the
  // diff body — it does NOT release the query key.
  it("toggling View diff does not unsubscribe useProposalDetail for an open proposal", () => {
    mockUseProposalDetail.mockReturnValue({
      data: {
        proposal: buildProposal(),
        draftBody: "<p>after</p>",
        currentBody: "<p>before</p>",
        currentBodyError: null,
        targetMeta: null,
        targetMetaError: null,
      },
      isLoading: false,
    });
    render(
      <ProposalRow
        proposal={buildProposal({ status: "open" })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    // First click → diff panel becomes visible.
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(screen.getByTestId("proposal-diff-container")).toBeInTheDocument();
    // Second click → diff panel disappears, but the proposal stays
    // `open` so the hook continues to be called with the id.
    fireEvent.click(screen.getByTestId("proposal-view-diff"));
    expect(screen.queryByTestId("proposal-diff-container")).not.toBeInTheDocument();
    expect(mockUseProposalDetail).toHaveBeenLastCalledWith("prop-1");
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

  // T2 — validation-failed banner renders the dynamic copy with the
  // status-code suffix AND surfaces the truncated Confluence response
  // body inside a collapsed <details> block so reviewers can triage
  // without re-running the call.
  it("renders the validation-failed banner with status suffix + applyErrorDetail block", () => {
    const detail = '{"errors":[{"title":"Invalid storage format","detail":"unbalanced span tag"}]}';
    render(
      <ProposalRow
        proposal={buildProposal({
          status: "open",
          applyError: "validation-failed:400",
          applyErrorDetail: detail,
        })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    const banner = screen.getByTestId("proposal-apply-error");
    expect(banner).toHaveAttribute("data-apply-error", "validation-failed:400");
    expect(banner.textContent).toMatch(/HTTP 400/);
    expect(banner.textContent).toMatch(/malformed/i);
    const details = screen.getByTestId("proposal-apply-error-detail");
    expect(details).toBeInTheDocument();
    expect(details.textContent).toContain("unbalanced span tag");
  });

  it("does NOT render applyErrorDetail block when detail is null", () => {
    render(
      <ProposalRow
        proposal={buildProposal({
          status: "open",
          applyError: "version-conflict",
          applyErrorDetail: null,
        })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-apply-error-detail")).not.toBeInTheDocument();
  });

  // A4 — target-state-blocked: target Confluence page isn't `current`.
  // Three subvariants share the same trust contract: the user MUST act
  // in Confluence before any retry can succeed, so the UI hides Retry
  // entirely and renders `applyErrorDetail` as a clickable anchor
  // (it's a URL, not a JSON body) labelled "Open in Confluence ↗".
  for (const state of ["draft", "archived", "trashed"] as const) {
    it(`renders target-state-blocked:${state} with anchor + NO Retry button + disabled Approve`, () => {
      const link = "https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=1343490";
      // F2 — Approve only enables when writeback is on + match is trusted.
      mockUseLlmFeatures.mockReturnValue({
        data: {
          docBodyToLLM: true,
          drafterTokenBudgetPerHour: 10000,
          confluenceWritebackEnabled: true,
        },
        isLoading: false,
        error: null,
      });
      render(
        <ProposalRow
          proposal={buildProposal({
            status: "open",
            applyError: `target-state-blocked:${state}`,
            applyErrorDetail: link,
          })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const banner = screen.getByTestId("proposal-apply-error");
      expect(banner).toHaveAttribute("data-apply-error", `target-state-blocked:${state}`);
      // State-specific copy hint — pin one keyword per state so a future
      // regression that pluralizes / re-words still trips the test
      // boundary.
      if (state === "draft") expect(banner.textContent).toMatch(/already in draft state/i);
      if (state === "archived") expect(banner.textContent).toMatch(/archived/i);
      if (state === "trashed") expect(banner.textContent).toMatch(/trash/i);
      // The anchor IS in the document, the <details> body block is NOT.
      const anchor = screen.getByTestId("proposal-apply-error-link") as HTMLAnchorElement;
      expect(anchor.href).toBe(link);
      expect(anchor.target).toBe("_blank");
      expect(screen.queryByTestId("proposal-apply-error-detail")).not.toBeInTheDocument();
      // Retry MUST NOT be in the DOM — clicking it would loop forever.
      expect(screen.queryByTestId("proposal-retry")).not.toBeInTheDocument();
      // Approve gated. (Tooltip content lives in Radix and only renders
      // on hover, so we only pin the disabled state at this layer; the
      // tooltip-copy chain is a pure derived value of the same booleans.)
      expect(screen.getByTestId("proposal-approve")).toBeDisabled();
    });
  }

  // B2 — TargetStateChip render contract. The chip mounts inline
  // next to the Approve button for OPEN proposals with writeback
  // enabled. Five visual states map to four behaviours: loading +
  // ready + blocked (existing-draft / archived / trashed) + error.
  describe("TargetStateChip", () => {
    beforeEach(() => {
      // F2 — Approve only enables when writeback is on, so the chip
      // only renders for these tests if we flip writeback on.
      mockUseLlmFeatures.mockReturnValue({
        data: {
          docBodyToLLM: true,
          drafterTokenBudgetPerHour: 10000,
          confluenceWritebackEnabled: true,
        },
        isLoading: false,
        error: null,
      });
    });

    it("renders 'Checking…' (loading) while detail is fetching, and disables Approve", () => {
      mockUseProposalDetail.mockReturnValue({ data: undefined, isLoading: true });
      render(
        <ProposalRow
          proposal={buildProposal({ status: "open" })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const chip = screen.getByTestId("target-state-chip");
      expect(chip).toHaveAttribute("data-target-state", "loading");
      expect(chip.textContent).toMatch(/checking/i);
      expect(screen.getByTestId("proposal-approve")).toBeDisabled();
    });

    it("renders 'Ready to publish' when pageStatus=current AND no existing draft, Approve enabled", () => {
      mockUseProposalDetail.mockReturnValue({
        data: {
          proposal: buildProposal({ status: "open" }),
          draftBody: "<p>x</p>",
          currentBody: "<p>y</p>",
          currentBodyError: null,
          targetMeta: { pageStatus: "current", version: 1, lastEditedAt: null, hasExistingDraft: false },
          targetMetaError: null,
        },
        isLoading: false,
      });
      render(
        <ProposalRow
          proposal={buildProposal({ status: "open" })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const chip = screen.getByTestId("target-state-chip");
      expect(chip).toHaveAttribute("data-target-state", "ready");
      expect(chip.textContent).toMatch(/ready/i);
      expect(screen.getByTestId("proposal-approve")).not.toBeDisabled();
    });

    it("renders 'Drafter abstained — Low confidence' when draftError is set (not 'Ready to publish')", () => {
      const proposalWithAbstain = buildProposal({ status: "open", draftError: "low-confidence" });
      mockUseProposalDetail.mockReturnValue({
        data: {
          proposal: proposalWithAbstain,
          draftBody: null,
          currentBody: "<p>y</p>",
          currentBodyError: null,
          targetMeta: { pageStatus: "current", version: 1, lastEditedAt: null, hasExistingDraft: false },
          targetMetaError: null,
        },
        isLoading: false,
      });
      render(
        <ProposalRow
          proposal={proposalWithAbstain}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const chip = screen.getByTestId("target-state-chip");
      expect(chip).toHaveAttribute("data-target-state", "abstained");
      expect(chip).toHaveAttribute("data-abstain-reason", "low-confidence");
      expect(chip.textContent).toMatch(/Drafter abstained/);
      expect(chip.textContent).toMatch(/Low confidence/);
      expect(chip.textContent).not.toMatch(/Ready to publish/);
    });

    it("renders 'Existing draft' (amber) when hasExistingDraft=true, disables Approve", () => {
      mockUseProposalDetail.mockReturnValue({
        data: {
          proposal: buildProposal({ status: "open" }),
          draftBody: "<p>x</p>",
          currentBody: "<p>y</p>",
          currentBodyError: null,
          targetMeta: { pageStatus: "current", version: 1, lastEditedAt: null, hasExistingDraft: true },
          targetMetaError: null,
        },
        isLoading: false,
      });
      render(
        <ProposalRow
          proposal={buildProposal({ status: "open" })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const chip = screen.getByTestId("target-state-chip");
      expect(chip).toHaveAttribute("data-target-state", "existing-draft");
      expect(chip.textContent).toMatch(/existing draft/i);
      expect(screen.getByTestId("proposal-approve")).toBeDisabled();
    });

    for (const lifecycle of ["archived", "trashed"] as const) {
      it(`renders red chip for pageStatus='${lifecycle}', disables Approve`, () => {
        mockUseProposalDetail.mockReturnValue({
          data: {
            proposal: buildProposal({ status: "open" }),
            draftBody: "<p>x</p>",
            currentBody: "<p>y</p>",
            currentBodyError: null,
            targetMeta: { pageStatus: lifecycle, version: 1, lastEditedAt: null, hasExistingDraft: false },
            targetMetaError: null,
          },
          isLoading: false,
        });
        render(
          <ProposalRow
            proposal={buildProposal({ status: "open" })}
            matchStatus="auto_linked"
            onDismiss={vi.fn()}
            pending={false}
          />,
        );
        const chip = screen.getByTestId("target-state-chip");
        expect(chip).toHaveAttribute("data-target-state", lifecycle);
        expect(chip.textContent).toMatch(new RegExp(`page is ${lifecycle}`, "i"));
        expect(screen.getByTestId("proposal-approve")).toBeDisabled();
      });
    }

    it("renders 'Live state unavailable' when targetMeta is null + targetMetaError set; Approve not blocked by this signal alone", () => {
      mockUseProposalDetail.mockReturnValue({
        data: {
          proposal: buildProposal({ status: "open" }),
          draftBody: "<p>x</p>",
          currentBody: null,
          currentBodyError: null,
          targetMeta: null,
          targetMetaError: "target-meta-fetch-failed",
        },
        isLoading: false,
      });
      render(
        <ProposalRow
          proposal={buildProposal({ status: "open" })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      const chip = screen.getByTestId("target-state-chip");
      expect(chip).toHaveAttribute("data-target-state", "unavailable");
      expect(chip.textContent).toMatch(/unavailable/i);
      // Approve is NOT pre-blocked by an error fetch — the A2.b backstop
      // will surface the precise reason if the user clicks.
      expect(screen.getByTestId("proposal-approve")).not.toBeDisabled();
    });

    it("does NOT render the chip for non-open proposals", () => {
      mockUseProposalDetail.mockReturnValue({ data: undefined, isLoading: false });
      render(
        <ProposalRow
          proposal={buildProposal({ status: "applied" })}
          matchStatus="auto_linked"
          onDismiss={vi.fn()}
          pending={false}
        />,
      );
      expect(screen.queryByTestId("target-state-chip")).not.toBeInTheDocument();
    });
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

describe("ProposalRow — S2.4 role gating", () => {
  it("Approver sees Approve + Reject CTAs", () => {
    mockUseMe.mockReturnValue({
      data: { membership: { role: "Approver", joinedAt: "2026-01-01T00:00:00Z" } },
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeInTheDocument();
    expect(screen.getByTestId("proposal-reject")).toBeInTheDocument();
    expect(screen.queryByTestId("proposal-viewer-hint")).not.toBeInTheDocument();
  });

  it("Owner sees Approve + Reject CTAs", () => {
    mockUseMe.mockReturnValue({
      data: { membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" } },
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-approve")).toBeInTheDocument();
    expect(screen.getByTestId("proposal-reject")).toBeInTheDocument();
  });

  it("Viewer sees neither Approve nor Reject — only the Read-only hint", () => {
    mockUseMe.mockReturnValue({
      data: { membership: { role: "Viewer", joinedAt: "2026-01-01T00:00:00Z" } },
    });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-approve")).not.toBeInTheDocument();
    expect(screen.queryByTestId("proposal-reject")).not.toBeInTheDocument();
    expect(screen.getByTestId("proposal-viewer-hint")).toBeInTheDocument();
  });

  it("missing membership (orphan user) falls back to hidden CTAs", () => {
    // Edge case: useMe returns no membership — better to under-show than
    // over-show (the backend would 403 anyway).
    mockUseMe.mockReturnValue({ data: { membership: undefined } });
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-approve")).not.toBeInTheDocument();
    expect(screen.queryByTestId("proposal-reject")).not.toBeInTheDocument();
    expect(screen.getByTestId("proposal-viewer-hint")).toBeInTheDocument();
  });
});

describe("ProposalRow — S2.6 'Yours' badge", () => {
  it("renders the Yours badge when proposal.isYours === true", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ isYours: true })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByTestId("proposal-yours-badge")).toBeInTheDocument();
  });

  it("does NOT render the badge when proposal.isYours === false", () => {
    render(
      <ProposalRow
        proposal={buildProposal({ isYours: false })}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-yours-badge")).not.toBeInTheDocument();
  });

  it("does NOT render the badge when isYours is absent (back-compat with old payloads)", () => {
    render(
      <ProposalRow
        proposal={buildProposal()}
        matchStatus="auto_linked"
        onDismiss={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.queryByTestId("proposal-yours-badge")).not.toBeInTheDocument();
  });
});
