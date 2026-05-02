import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { FreshnessItem, MatchEvidence } from "../data/types";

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
vi.mock("../hooks/useProposals", () => ({
  useProposals: (params: { matchId?: string | null; status?: string }) => mockUseProposals(params),
  useDismissProposal: () => ({ mutate: mockDismissMutate, isPending: false }),
}));

// P1.4d — DetailPanel now also fetches event-driven freshness evidence.
// Mock the hook so existing tests don't have to wrap with ClerkProvider.
const mockUseFreshnessDetail = vi.fn();
vi.mock("../hooks/useFreshnessDetail", () => ({
  useFreshnessDetail: (pageId: string | null) => mockUseFreshnessDetail(pageId),
}));

import DetailPanel from "../components/dashboard/DetailPanel";

const baseItem: FreshnessItem = {
  id: "fs-1",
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
    createdAt: "2026-04-20T00:00:00Z",
    updatedAt: "2026-04-20T00:00:00Z",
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

  it("dismiss button calls useDismissProposal with the proposal id", () => {
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseProposals.mockReturnValue({ data: [driftingProposal], isLoading: false });
    render(<DetailPanel item={baseItem} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId("proposal-dismiss"));
    expect(mockDismissMutate).toHaveBeenCalledWith({
      id: "prop-1",
      reason: expect.any(String),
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
