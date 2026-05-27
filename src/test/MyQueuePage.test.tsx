import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DocUpdateProposal } from "../data/types";

// S2.1 — MyQueuePage uses useProposals + useMe + react-router Link. Mock
// both hooks; the contract under test is rendering paths (loading, error,
// empty, populated) and the assignedTo="me" wiring.

const mockUseProposals = vi.fn();
const mockUseMe = vi.fn();

vi.mock("../hooks/useProposals", () => ({
  useProposals: (params: { assignedTo?: "me" }) => mockUseProposals(params),
}));

vi.mock("../hooks/useMe", () => ({
  useMe: () => mockUseMe(),
}));

import MyQueuePage from "../pages/MyQueuePage";

const render = (ui: ReactElement) =>
  rtlRender(
    <MemoryRouter>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>,
  );

function makeProposal(overrides: Partial<DocUpdateProposal> = {}): DocUpdateProposal {
  return {
    id: "prop-1",
    orgId: "org-1",
    matchId: "match-1",
    docSourceId: "ds-1",
    triggeringState: "stale",
    status: "open",
    changeSummary: "Billing flow now batches at 200 instead of 50.",
    relatedCommits: null,
    dismissedReason: null,
    dismissedCategory: null,
    draftBodyHash: null,
    draftedAt: "2026-05-25T00:00:00Z",
    draftSignalIds: [],
    draftEventIds: [],
    draftModel: null,
    draftError: null,
    applyingAt: null,
    appliedAt: null,
    appliedByClerkUserId: null,
    dismissedByClerkUserId: null,
    dismissedAt: null,
    confluenceDraftLink: null,
    applyError: null,
    applyErrorDetail: null,
    createdAt: "2026-05-20T00:00:00Z",
    updatedAt: "2026-05-25T00:00:00Z",
    docSource: { id: "ds-1", title: "Billing service docs", url: "https://wiki.example.com/billing" },
    match: { id: "match-1", status: "confirmed", repoId: "r-1", specId: null, serviceId: "svc-1" },
    ...overrides,
  };
}

describe("MyQueuePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMe.mockReturnValue({ data: { membership: { role: "Approver" } } });
  });

  it("calls useProposals with assignedTo='me'", () => {
    mockUseProposals.mockReturnValue({ data: [], isLoading: false, isError: false });
    render(<MyQueuePage />);
    expect(mockUseProposals).toHaveBeenCalledWith({ assignedTo: "me" });
  });

  it("renders the role chip from useMe", () => {
    mockUseProposals.mockReturnValue({ data: [], isLoading: false, isError: false });
    render(<MyQueuePage />);
    const chip = screen.getByTestId("my-queue-role-chip");
    expect(chip).toHaveTextContent(/Your role:\s*Approver/);
  });

  it("hides the role chip when useMe has no membership", () => {
    mockUseMe.mockReturnValue({ data: { membership: undefined } });
    mockUseProposals.mockReturnValue({ data: [], isLoading: false, isError: false });
    render(<MyQueuePage />);
    expect(screen.queryByTestId("my-queue-role-chip")).not.toBeInTheDocument();
  });

  it("shows the loading state while fetching", () => {
    mockUseProposals.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    render(<MyQueuePage />);
    expect(screen.getByTestId("my-queue-loading")).toBeInTheDocument();
  });

  it("shows the error state on fetch error", () => {
    mockUseProposals.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    render(<MyQueuePage />);
    expect(screen.getByTestId("my-queue-error")).toBeInTheDocument();
  });

  it("shows the empty state when the queue is empty", () => {
    mockUseProposals.mockReturnValue({ data: [], isLoading: false, isError: false });
    render(<MyQueuePage />);
    const empty = screen.getByTestId("my-queue-empty");
    expect(empty).toBeInTheDocument();
    // Copy update 2026-05-27: My queue is now org-wide for Owner/Approver,
    // so the empty state no longer mentions Champion-assignment as the
    // remedy. New copy reflects "nothing to act on right now".
    expect(empty).toHaveTextContent(/No open proposals/);
  });

  it("renders one row per proposal with title + state badge + Open link", () => {
    const proposals = [
      makeProposal({ id: "p-stale", triggeringState: "stale" }),
      makeProposal({
        id: "p-drift",
        triggeringState: "drifting",
        matchId: "match-2",
        docSource: { id: "ds-2", title: "Auth docs", url: null },
      }),
    ];
    mockUseProposals.mockReturnValue({ data: proposals, isLoading: false, isError: false });
    render(<MyQueuePage />);
    expect(screen.getByTestId("my-queue-list")).toBeInTheDocument();
    expect(screen.getByTestId("my-queue-row-p-stale")).toHaveAttribute("data-state", "stale");
    expect(screen.getByTestId("my-queue-row-p-drift")).toHaveAttribute("data-state", "drifting");
    expect(screen.getByText("Billing service docs")).toBeInTheDocument();
    expect(screen.getByText("Auth docs")).toBeInTheDocument();
    // Open link deeplinks back to the freshness page with matchId.
    const open = screen.getByTestId("my-queue-open-p-stale");
    expect(open).toHaveAttribute("href", "/dashboard?matchId=match-1");
  });

  it("shows a drafting indicator while the draft hasn't landed yet", () => {
    const drafting = makeProposal({
      id: "p-drafting",
      draftedAt: null,
      draftError: null,
    });
    mockUseProposals.mockReturnValue({ data: [drafting], isLoading: false, isError: false });
    render(<MyQueuePage />);
    expect(screen.getByTestId("my-queue-drafting-p-drafting")).toBeInTheDocument();
  });

  it("falls back to 'Untitled doc' when docSource is missing", () => {
    const noSource = makeProposal({ id: "p-headless", docSource: undefined });
    mockUseProposals.mockReturnValue({ data: [noSource], isLoading: false, isError: false });
    render(<MyQueuePage />);
    expect(screen.getByText("Untitled doc")).toBeInTheDocument();
  });

  it("renders the Yours badge on rows the API stamps with isYours=true", () => {
    // S2.6 — defensive: the backend marks isYours per-row. MyQueuePage
    // trusts that stamp rather than assuming every row qualifies.
    mockUseProposals.mockReturnValue({
      data: [
        makeProposal({ id: "p-yours", isYours: true }),
        makeProposal({ id: "p-not", isYours: false }),
      ],
      isLoading: false,
      isError: false,
    });
    render(<MyQueuePage />);
    expect(screen.getByTestId("my-queue-yours-p-yours")).toBeInTheDocument();
    expect(screen.queryByTestId("my-queue-yours-p-not")).not.toBeInTheDocument();
  });
});
