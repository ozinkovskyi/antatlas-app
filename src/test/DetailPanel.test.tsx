import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { FreshnessItem, MatchEvidence } from "../data/types";

// E3 — ProposalRow uses Tooltip + Link, so wrap every render in providers
// to satisfy Radix + react-router context.
const render = (ui: ReactElement) =>
  rtlRender(
    <MemoryRouter>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>,
  );

// Mock the match evidence hooks so DetailPanel can render without an Auth provider
// or a QueryClient. The contract under test is: DetailPanel mounts MatchEvidencePanel
// when item.matchId is set, and hides the section entirely when it isn't.
const mockUseMatchEvidence = vi.fn();
const mockApproveMutate = vi.fn();
const mockRejectMutate = vi.fn();
const mockDeferMutate = vi.fn();
const mockEditMutate = vi.fn();

vi.mock("../hooks/useMatchEvidence", () => ({
  useMatchEvidence: (matchId: string | null) => mockUseMatchEvidence(matchId),
  useApproveMatch: () => ({ mutate: mockApproveMutate, isPending: false }),
  useRejectMatch: () => ({ mutate: mockRejectMutate, isPending: false }),
  useDeferMatch: () => ({ mutate: mockDeferMutate, isPending: false }),
  useEditMatch: () => ({ mutate: mockEditMutate, isPending: false }),
}));

const mockUseProposals = vi.fn();
const mockDismissMutate = vi.fn();
const mockApproveProposalMutate = vi.fn();
const mockUseProposalDetail = vi.fn();
vi.mock("../hooks/useProposals", () => ({
  useProposals: (params: { matchId?: string | null; status?: string }) => mockUseProposals(params),
  useDismissProposal: () => ({ mutate: mockDismissMutate, isPending: false }),
  useApproveProposal: () => ({ mutate: mockApproveProposalMutate, isPending: false }),
  useProposalDetail: (id: string | null) => mockUseProposalDetail(id),
  useRetryProposalDraft: () => ({ mutate: vi.fn(), isPending: false }),
}));

// E3 — ProposalRow uses useLlmFeatures to gate the Approve button on consent.
const mockUseLlmFeatures = vi.fn();
vi.mock("@/hooks/useLlmFeatures", () => ({
  useLlmFeatures: () => mockUseLlmFeatures(),
  useUpdateLlmFeatures: () => ({ mutate: vi.fn(), isPending: false }),
}));

// P1.4d — DetailPanel now also fetches event-driven freshness evidence.
// Mock the hook so existing tests don't have to wrap with ClerkProvider.
// P3.A.2 — same module exports useToggleEvergreen which the EvergreenToggle
// section uses; mocking only useFreshnessDetail leaves the second export
// undefined, so tests covering the toggle would crash on render. We expose
// both with module-level controls so individual tests can drive them.
const mockUseFreshnessDetail = vi.fn();
const mockToggleEvergreenMutate = vi.fn();
const mockUseToggleEvergreenState = { isPending: false };
vi.mock("../hooks/useFreshnessDetail", () => ({
  useFreshnessDetail: (pageId: string | null) => mockUseFreshnessDetail(pageId),
  useToggleEvergreen: () => ({
    mutate: mockToggleEvergreenMutate,
    get isPending() { return mockUseToggleEvergreenState.isPending; },
  }),
}));

// M1 — DetailPanel uses useMarkPageUpdated from `@/hooks/useFreshness`.
// Stub it so the test doesn't need a QueryClientProvider wrapper or
// network mock. Individual tests can override `mockMarkPageUpdatedMutate`
// to drive success/error paths.
const mockMarkPageUpdatedMutate = vi.fn();
const mockUseMarkPageUpdatedState = { isPending: false };
vi.mock("@/hooks/useFreshness", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useFreshness")>(
    "@/hooks/useFreshness",
  );
  return {
    ...actual,
    useMarkPageUpdated: () => ({
      mutate: mockMarkPageUpdatedMutate,
      get isPending() { return mockUseMarkPageUpdatedState.isPending; },
    }),
  };
});

const mockToast = vi.fn();
vi.mock("../hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

// S2.4 — ProposalRow gates Approve/Reject on useMe().membership.role.
// DetailPanel mounts ProposalRow, so stub useMe to Owner here. Tests
// asserting Viewer behaviour live in ProposalRow.test.tsx.
vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({
    data: { membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" } },
  }),
}));

import DetailPanel from "../components/dashboard/DetailPanel";

const baseItem: FreshnessItem = {
  id: "fs-1",
  // M1 — `pageId` gates the "Mark as updated" button render. Most
  // pre-M1 fixtures didn't need it; setting here so the action cluster
  // renders fully for tests that exercise it.
  pageId: "page-1",
  status: "yellow",
  pageTitle: "API Reference",
  space: "API",
  repo: "acme/api",
  staleDays: 12,
  lastCodeChange: "2024-06-01T00:00:00Z",
  lastDocUpdate: "2024-05-20T00:00:00Z",
  confluenceUrl: "https://acme.atlassian.net/wiki/spaces/API/pages/cf-1",
  commits: [],
  isAiGenerated: false,
  matchId: "match-1",
};

const trustedEvidence: MatchEvidence = {
  matchId: "match-1",
  docSourceId: "ds-1",
  status: "auto_linked",
  target: { kind: "repo", id: "repo-1", name: "acme/api", url: "https://github.com/acme/api" },
  signals: [
    {
      type: "repo_url",
      source: "doc-body",
      value: "github.com/acme/api",
      weight: 1.0,
      evidenceText: "https://github.com/acme/api",
      evidenceLocation: "doc body",
    },
  ],
  freshness: { state: "drifting", reason: "code changed 12 days after doc" },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUseProposals.mockReturnValue({ data: [], isLoading: false });
  // P1.4d — default to "no evidence yet" for tests that don't care about it
  mockUseFreshnessDetail.mockReturnValue({ data: undefined, isLoading: false });
  // E3 — defaults: consent OFF (matches production default), detail not loaded.
  mockUseLlmFeatures.mockReturnValue({ data: { docBodyToLLM: false, drafterTokenBudgetPerHour: 10000 }, isLoading: false });
  mockUseProposalDetail.mockReturnValue({ data: undefined, isLoading: false });
});

describe("DetailPanel — match evidence wiring (T2)", () => {
  it("does not render the evidence section when item.matchId is null", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    render(
      <DetailPanel item={{ ...baseItem, matchId: null }} onClose={() => {}} />,
    );
    expect(screen.queryByTestId("match-evidence-section")).not.toBeInTheDocument();
  });

  it("renders the section header but does not fetch until expanded (lazy)", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    expect(screen.getByTestId("match-evidence-section")).toBeInTheDocument();
    // Toggle is collapsed by default — useMatchEvidence is called with null (disabled).
    expect(mockUseMatchEvidence).toHaveBeenLastCalledWith(null);
  });

  it("expands on click and fetches evidence for the match id", () => {
    mockUseMatchEvidence.mockReturnValue({ data: trustedEvidence, isLoading: false, error: null });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId("match-evidence-toggle"));
    expect(mockUseMatchEvidence).toHaveBeenLastCalledWith("match-1");
    expect(screen.getByTestId("match-evidence-panel")).toBeInTheDocument();
    expect(screen.getByText(/Linked because:/i)).toBeInTheDocument();
  });

  it("shows a loading state while evidence is fetching", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: true, error: null });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("match-evidence-toggle"));
    expect(screen.getByTestId("match-evidence-loading")).toBeInTheDocument();
  });

  it("shows an error state if evidence fetch fails", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: new Error("boom") });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("match-evidence-toggle"));
    expect(screen.getByTestId("match-evidence-error")).toBeInTheDocument();
  });

  it("approve button on a needs_review match calls useApproveMatch with the match id", () => {
    const needsReview: MatchEvidence = { ...trustedEvidence, status: "needs_review", freshness: null };
    mockUseMatchEvidence.mockReturnValue({ data: needsReview, isLoading: false, error: null });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId("match-evidence-toggle"));
    fireEvent.click(screen.getByTestId("action-approve"));
    expect(mockApproveMutate).toHaveBeenCalledWith({ matchId: "match-1" });
  });
});

describe("DetailPanel — proposals (T7)", () => {
  const driftingProposal = {
    id: "prop-1",
    orgId: "org-1",
    matchId: "match-1",
    docSourceId: "ds-1",
    triggeringState: "drifting" as const,
    status: "open" as const,
    changeSummary: "API renamed; doc references old name",
    relatedCommits: [
      { sha: "abc1234567", message: "rename endpoint", author: "alice", date: "2026-04-20", repoName: "api" },
    ],
    dismissedReason: null,
    // E3 — F3 fields required by ProposalRow. This fixture represents a
    // proposal where the drafter has already produced a draft body.
    dismissedCategory: null,
    draftBodyHash: "sha256-abc",
    draftedAt: "2026-04-20T00:05:00Z",
    draftSignalIds: ["sig-1"],
    draftEventIds: ["evt-1"],
    draftModel: "claude-sonnet-4-6",
    draftError: null,
    applyingAt: null,
    appliedAt: null,
    confluenceDraftLink: null,
    applyError: null,
    applyErrorDetail: null,
    createdAt: "2026-04-20T00:00:00Z",
    updatedAt: "2026-04-20T00:05:00Z",
  };

  it("hides proposals section when there are none", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [], isLoading: false });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);
    expect(screen.queryByTestId("proposals-section")).not.toBeInTheDocument();
  });

  it("shows open proposals with summary and commit list", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [driftingProposal], isLoading: false });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    expect(screen.getByTestId("proposals-section")).toBeInTheDocument();
    expect(screen.getByText(/Suggested updates \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/API renamed/)).toBeInTheDocument();
    expect(screen.getByTestId("proposal-commit")).toHaveTextContent("abc1234");
  });

  it("reject dropdown calls useDismissProposal with the proposal id + structured category", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [driftingProposal], isLoading: false });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    // Open the reject dropdown, then click "wrong-scope".
    fireEvent.click(screen.getByTestId("proposal-reject"));
    fireEvent.click(screen.getByTestId("proposal-reject-wrong-scope"));
    expect(mockDismissMutate).toHaveBeenCalledWith({
      id: "prop-1",
      reason: expect.any(String),
      category: "wrong-scope",
    });
  });

  it("does not query proposals when matchId is null", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [], isLoading: false });
    render(<DetailPanel item={{ ...baseItem, matchId: null }} onClose={() => {}} />);
    expect(screen.queryByTestId("proposals-section")).not.toBeInTheDocument();
  });

  it("renders an 'unreachable' badge for force-pushed-away commits", () => {
    const proposalWithForcePushed = {
      ...driftingProposal,
      relatedCommits: [
        { sha: "abc1234567", message: "rename endpoint", author: "alice", date: "2026-04-20", repoName: "api", unreachable: true as const },
        { sha: "def7654321", message: "drop legacy field", author: "bob",   date: "2026-04-21", repoName: "api" },
      ],
    };
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [proposalWithForcePushed], isLoading: false });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    const rows = screen.getAllByTestId("proposal-commit");
    expect(rows).toHaveLength(2);
    // The first commit (force-pushed away) carries the data marker AND the visible badge.
    expect(rows[0]).toHaveAttribute("data-unreachable", "true");
    expect(rows[0]).toContainElement(screen.getByTestId("proposal-commit-unreachable-badge"));
    // The reachable commit must not carry the marker.
    expect(rows[1]).not.toHaveAttribute("data-unreachable");
  });
});

// ─── P3.A.2 — Evergreen toggle ───────────────────────────────────────

describe("DetailPanel — evergreen toggle (P3.A.2)", () => {
  beforeEach(() => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseToggleEvergreenState.isPending = false;
  });

  function freshnessFixture(over: { docSourceId?: string | null; evergreen?: boolean } = {}) {
    return {
      data: {
        id: "fs-1",
        pageId: baseItem.id,
        pageTitle: baseItem.pageTitle,
        confluencePageId: "cf-1",
        score: "drifting",
        state: "drifting",
        reason: "code changed",
        staleDays: 12,
        spaceKey: "API",
        spaceName: "API",
        docLastUpdatedAt: null,
        codeLastChangedAt: null,
        changeSummary: null,
        computedAt: "2024-06-01T00:00:00Z",
        docSourceId: "docSourceId" in over ? over.docSourceId : "ds-1",
        evergreen: over.evergreen ?? false,
        evidence: { events: [], signals: [], truncated: { events: false, signals: false } },
      },
      isLoading: false,
    };
  }

  it("does NOT render the evergreen section when docSourceId is null", () => {
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ docSourceId: null }));
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.queryByText("Evergreen doc")).not.toBeInTheDocument();
  });

  it("renders the section + helper copy when docSourceId is present", () => {
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ docSourceId: "ds-1" }));
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.getByText("Evergreen doc")).toBeInTheDocument();
    // Copy explicitly says breaking spec changes still demote — a
    // user-facing invariant tied to P2.9's backend behavior.
    expect(screen.getByText(/Breaking spec changes/)).toBeInTheDocument();
  });

  it("switch reflects the current evergreen flag (false → unchecked, true → checked)", () => {
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ evergreen: false }));
    const { rerender } = render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.getByRole("switch", { name: "Evergreen" })).toHaveAttribute("aria-checked", "false");

    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ evergreen: true }));
    rerender(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.getByRole("switch", { name: "Evergreen" })).toHaveAttribute("aria-checked", "true");
  });

  it("clicking the switch invokes the mutation with the new value + the docSourceId", () => {
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ docSourceId: "ds-1", evergreen: false }));
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("switch", { name: "Evergreen" }));
    expect(mockToggleEvergreenMutate).toHaveBeenCalledWith(
      { docSourceId: "ds-1", evergreen: true },
      expect.any(Object),
    );
  });

  it("flips optimistically before the mutation resolves", () => {
    // Mutation never settles — but the switch should already show the new state.
    mockToggleEvergreenMutate.mockImplementation(() => { /* never resolves */ });
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ evergreen: false }));
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    const switchEl = screen.getByRole("switch", { name: "Evergreen" });
    expect(switchEl).toHaveAttribute("aria-checked", "false");
    fireEvent.click(switchEl);
    expect(switchEl).toHaveAttribute("aria-checked", "true");
  });

  it("on mutation error: switch rolls back AND a destructive toast surfaces", () => {
    // Drive mutate's onError synchronously so we can assert the rollback.
    mockToggleEvergreenMutate.mockImplementation((_payload, opts: { onError?: () => void }) => {
      opts.onError?.();
    });
    mockUseFreshnessDetail.mockReturnValue(freshnessFixture({ evergreen: false }));
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    const switchEl = screen.getByRole("switch", { name: "Evergreen" });
    fireEvent.click(switchEl);
    // After the synchronous onError, the optimistic flip should reverse.
    expect(switchEl).toHaveAttribute("aria-checked", "false");
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });
});

// M1 — "Mark as updated" attestation. Surfaces after the user publishes
// a Confluence edit so the dashboard flips to Fresh without needing the
// webhook chain (not auto-subscribed) or a full Refresh roundtrip.
describe("DetailPanel — Mark as updated (M1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // DetailPanel destructures { data, isLoading } from useFreshnessDetail,
    // so the mock must return the query shape (not undefined).
    mockUseFreshnessDetail.mockReturnValue({ data: undefined, isLoading: false });
    mockUseMarkPageUpdatedState.isPending = false;
  });

  it("renders the Mark-updated button when the item has a pageId + confluenceUrl", () => {
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.getByTestId("detail-mark-updated")).toBeInTheDocument();
  });

  it("calls the mutate hook with the page id when clicked", () => {
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("detail-mark-updated"));
    expect(mockMarkPageUpdatedMutate).toHaveBeenCalledTimes(1);
    expect(mockMarkPageUpdatedMutate.mock.calls[0]?.[0]).toBe(baseItem.pageId);
  });

  it("shows a success toast on mutation success", () => {
    mockMarkPageUpdatedMutate.mockImplementation(
      (_pageId: string, opts: { onSuccess?: () => void }) => {
        opts.onSuccess?.();
      },
    );
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("detail-mark-updated"));
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Marked as updated" }),
    );
  });

  it("shows a destructive toast on mutation error", () => {
    mockMarkPageUpdatedMutate.mockImplementation(
      (_pageId: string, opts: { onError?: (err: Error) => void }) => {
        opts.onError?.(new Error("boom"));
      },
    );
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("detail-mark-updated"));
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("disables the button while the mutation is pending (no double-click)", () => {
    mockUseMarkPageUpdatedState.isPending = true;
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    expect(screen.getByTestId("detail-mark-updated")).toBeDisabled();
  });

  // M1.b — gate: don't surface the button on already-Fresh rows. It's
  // attestation UX; showing it on Fresh rows is noise.
  it("does NOT render on items already in Fresh state (status='green')", () => {
    render(
      <DetailPanel item={{ ...baseItem, status: "green" }} onClose={vi.fn()} />,
    );
    expect(screen.queryByTestId("detail-mark-updated")).not.toBeInTheDocument();
  });

  // M1.b — after a successful mutate, the button vanishes in-place
  // without waiting for the freshness query to refetch. Decouples the
  // UX from the parent's stale `selectedItem` reference.
  it("hides immediately after a successful click (optimistic)", () => {
    mockMarkPageUpdatedMutate.mockImplementation(
      (_pageId: string, opts: { onSuccess?: () => void }) => {
        opts.onSuccess?.();
      },
    );
    render(<DetailPanel item={baseItem} onClose={vi.fn()} />);
    // Pre-click: button is in the document.
    const btn = screen.getByTestId("detail-mark-updated");
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    // Post-click (synchronous onSuccess flips local state): gone.
    expect(screen.queryByTestId("detail-mark-updated")).not.toBeInTheDocument();
  });
});
