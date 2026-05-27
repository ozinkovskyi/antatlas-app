import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

// Mock the match hooks so the page renders without a QueryClient or Auth provider.
const mockUseReviewQueue = vi.fn();
const mockUseMatchEvidence = vi.fn();
const mockUseQueueSummary = vi.fn();
const mockApproveMutate = vi.fn();
const mockRejectMutate = vi.fn();
const mockDeferMutate = vi.fn();
const mockEditMutate = vi.fn();
const mockReviveMutate = vi.fn();
const mockUnconfirmMutate = vi.fn();

vi.mock("../hooks/useMatchEvidence", () => ({
  useReviewQueue: (opts: unknown) => mockUseReviewQueue(opts),
  useMatchEvidence: (matchId: string | null) => mockUseMatchEvidence(matchId),
  useQueueSummary: () => mockUseQueueSummary(),
  useApproveMatch: () => ({ mutate: mockApproveMutate, isPending: false }),
  useRejectMatch: () => ({ mutate: mockRejectMutate, isPending: false }),
  useDeferMatch: () => ({ mutate: mockDeferMutate, isPending: false }),
  useEditMatch: () => ({ mutate: mockEditMutate, isPending: false }),
  useReviveMatch: () => ({ mutate: mockReviveMutate, isPending: false }),
  useUnconfirmMatch: () => ({ mutate: mockUnconfirmMutate, isPending: false }),
}));

const mockToast = vi.fn();
vi.mock("../hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

// useMe powers Viewer/Approver/Owner role gating on the page. Default is Owner
// so the pre-existing test cases (which all assert action buttons) keep passing
// without per-test setup. The Viewer-gating describe block overrides this.
const mockUseMe = vi.fn();
vi.mock("../hooks/useMe", () => ({
  useMe: () => mockUseMe(),
}));

import ReviewQueuePage from "../pages/ReviewQueuePage";
import { TooltipProvider } from "../components/ui/tooltip";

// Tab state is URL-driven (NR-2), so the page must mount inside a Router. The
// LocationProbe lets a few tests assert the URL after a tab click.
let lastSearch = "";
function LocationProbe() {
  const location = useLocation();
  lastSearch = location.search;
  return null;
}

function renderPage(initialEntry: string = "/dashboard/review") {
  return render(
    <TooltipProvider delayDuration={0}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <ReviewQueuePage />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

const baseItem = {
  matchId: "match-1",
  status: "needs_review" as const,
  score: 65,
  decidedAt: "2026-04-20T12:00:00.000Z",
  updatedAt: "2026-04-20T12:00:00.000Z",
  docSource: {
    id: "ds-1",
    title: "Payments API Reference",
    url: "https://acme.atlassian.net/wiki/spaces/API/pages/cf-1",
    provider: "confluence",
  },
  target: {
    kind: "repo" as const,
    id: "repo-1",
    name: "acme/api",
    url: "https://github.com/acme/api",
  },
  signalCount: 3,
  topSignalType: "repo_url" as const,
  lastDecisionReason: null as string | null,
};

function pageOf(items: unknown[], opts: { total?: number; hasMore?: boolean } = {}) {
  return {
    data: {
      items,
      total: opts.total ?? items.length,
      page: 1,
      pageSize: 50,
      hasMore: opts.hasMore ?? false,
    },
    isLoading: false,
    isError: false,
    error: null,
  };
}

const baseEvidence = {
  matchId: "match-1",
  docSourceId: "ds-1",
  status: "needs_review" as const,
  target: {
    kind: "repo" as const,
    id: "repo-1",
    name: "acme/api",
    url: "https://github.com/acme/api",
  },
  signals: [
    {
      type: "repo_url" as const,
      weight: 1.0,
      evidenceText: "https://github.com/acme/api",
      evidenceLocation: "Page body",
    },
  ],
  freshness: null,
};

describe("ReviewQueuePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-owner",
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    // Default: no row selected → useMatchEvidence is called with null and returns idle.
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseQueueSummary.mockReturnValue({
      data: {
        buckets: {
          needs_review: 0,
          auto_linked: 0,
          unmapped: 0,
          confirmed: 0,
          rejected: 0,
          deferred: 0,
        },
        tabs: { open: 0, trusted: 0, archive: 0 },
      },
    });
  });

  it("requests the Open tab by default and renders a queue row with target + top signal", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();

    // "open" is the virtual tab that aggregates needs_review + auto_linked + unmapped
    // on the API side. pageSize: 50 discriminates the main fetch from the per-tab
    // pageSize:1 count fetches.
    expect(mockUseReviewQueue).toHaveBeenCalledWith(
      expect.objectContaining({ status: "open", page: 1, pageSize: 50 }),
    );
    expect(screen.getByText("Payments API Reference")).toBeInTheDocument();
    expect(screen.getByText("acme/api")).toBeInTheDocument();
    expect(screen.getByText("GitHub URL")).toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  it("approve button on a queue row dispatches useApproveMatch with the match id", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("approve-match-1"));

    expect(mockApproveMutate).toHaveBeenCalledWith(
      { matchId: "match-1" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("clicking reject opens the reason dialog and skips the mutation when canceled", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("reject-match-1"));

    expect(screen.getByTestId("reject-reason-dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Cancel"));

    expect(mockRejectMutate).not.toHaveBeenCalled();
  });

  it("submitting reject from a preset chip calls useRejectMatch with that reason", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("reject-match-1"));
    fireEvent.click(screen.getByTestId("reject-preset-wrong-target"));
    fireEvent.click(screen.getByTestId("reject-submit"));

    expect(mockRejectMutate).toHaveBeenCalledWith(
      { matchId: "match-1", reason: "Wrong target" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("typed reject text overrides the selected preset", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("reject-match-1"));
    fireEvent.click(screen.getByTestId("reject-preset-wrong-target"));
    fireEvent.change(screen.getByTestId("reject-reason-text"), {
      target: { value: "doc is for v1, repo is v2" },
    });
    fireEvent.click(screen.getByTestId("reject-submit"));

    expect(mockRejectMutate).toHaveBeenCalledWith(
      { matchId: "match-1", reason: "doc is for v1, repo is v2" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("reject submit is disabled when no preset and no text are provided", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("reject-match-1"));

    expect(screen.getByTestId("reject-submit")).toBeDisabled();
  });

  it("defer dispatches useDeferMatch", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();
    fireEvent.click(screen.getByTestId("defer-match-1"));

    expect(mockDeferMutate).toHaveBeenCalledWith(
      { matchId: "match-1" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("switching tab refetches the chosen status and resets page to 1", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([]));

    renderPage();
    fireEvent.click(screen.getByText("Trusted"));

    expect(mockUseReviewQueue).toHaveBeenCalledWith(
      expect.objectContaining({ status: "trusted", page: 1, pageSize: 50 }),
    );
  });

  it("renders the inbox-zero state when the Open tab is empty", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([]));

    renderPage();

    expect(screen.getByTestId("inbox-zero")).toBeInTheDocument();
    expect(screen.getByText(/Inbox zero/i)).toBeInTheDocument();
  });

  it("renders the generic empty state when a non-default tab is empty", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([]));

    // Land on a single MatchStatus directly (no top-level tab labelled
    // "Confirmed" exists anymore — Trusted/Archive own those statuses now).
    renderPage("/dashboard/review?status=confirmed");

    expect(screen.queryByTestId("inbox-zero")).not.toBeInTheDocument();
    expect(screen.getByText(/No matches with status/)).toBeInTheDocument();
  });

  it("renders a loading spinner while fetching", () => {
    mockUseReviewQueue.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    });

    renderPage();

    expect(screen.getByText(/Loading queue/)).toBeInTheDocument();
  });

  it("surfaces a fetch error in-line with sanitized fallback for unknown messages", () => {
    mockUseReviewQueue.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { message: "boom" },
    });

    renderPage();

    // formatError sanitizes "boom" (unknown code) to the fallback string.
    expect(screen.getByText(/Failed to load queue/)).toBeInTheDocument();
    expect(screen.getByText(/Something went wrong/)).toBeInTheDocument();
  });

  it("hasMore=true keeps Next enabled; hasMore=false disables it", () => {
    const buildWrap = () => (
      <TooltipProvider delayDuration={0}>
        <MemoryRouter initialEntries={["/dashboard/review"]}>
          <LocationProbe />
          <ReviewQueuePage />
        </MemoryRouter>
      </TooltipProvider>
    );
    mockUseReviewQueue.mockReturnValueOnce(pageOf([baseItem], { total: 100, hasMore: true }));
    const { rerender } = render(buildWrap());
    const nextActive = screen.getByText("Next").closest("button")!;
    expect(nextActive).not.toBeDisabled();

    mockUseReviewQueue.mockReturnValueOnce(pageOf([baseItem], { total: 1, hasMore: false }));
    rerender(buildWrap());
    const nextLast = screen.getByText("Next").closest("button")!;
    expect(nextLast).toBeDisabled();
  });

  // RQ-3: Confidence chip replaces raw score.
  describe("confidence chip", () => {
    it("renders Strong tier for scores ≥ 70", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([{ ...baseItem, score: 80 }]));
      renderPage();
      const chip = screen.getByTestId("confidence-chip");
      expect(chip).toHaveAttribute("data-confidence-tier", "strong");
      expect(chip).toHaveTextContent("Strong");
    });

    it("renders Borderline tier for scores in [40, 70)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([{ ...baseItem, score: 50 }]));
      renderPage();
      const chip = screen.getByTestId("confidence-chip");
      expect(chip).toHaveAttribute("data-confidence-tier", "borderline");
      expect(chip).toHaveTextContent("Borderline");
    });

    it("renders Weak tier for scores below 40", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([{ ...baseItem, score: 20 }]));
      renderPage();
      const chip = screen.getByTestId("confidence-chip");
      expect(chip).toHaveAttribute("data-confidence-tier", "weak");
      expect(chip).toHaveTextContent("Weak");
    });

    it("renders with confidence tier + label — score lives in the Radix tooltip (portal-mounted on hover)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([{ ...baseItem, score: 65 }]));
      renderPage();
      const chip = screen.getByTestId("confidence-chip");
      expect(chip).toHaveAttribute("data-confidence-tier", "borderline");
      expect(chip).toHaveTextContent("Borderline");
    });
  });

  // RQ-4 + reconciliation: tab counts come from /api/v1/matches/queue/summary,
  // the same canonical endpoint the Freshness "Needs review" badge reads. Every
  // tab takes its number from that one response so the surfaces cannot drift.
  describe("tab count badges", () => {
    it("renders per-bucket counts from the queue summary endpoint", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseQueueSummary.mockReturnValue({
        data: {
          buckets: {
            needs_review: 3,
            auto_linked: 8,
            unmapped: 14,
            confirmed: 4,
            rejected: 2,
            deferred: 5,
          },
          tabs: { open: 25, trusted: 4, archive: 7 },
        },
      });
      renderPage();
      // Open tab aggregates needs_review + auto_linked + unmapped via
      // summary.tabs.open — auto_linked is engine-only and still needs
      // human ratification, so it joins the action-required pile.
      expect(screen.getByTestId("tab-count-open")).toHaveTextContent("25");
      // Trusted tab is human-locked confirmed only. Reads summary.tabs.trusted.
      expect(screen.getByTestId("tab-count-trusted")).toHaveTextContent("4");
      // Archive tab aggregates rejected + deferred — both restorable in this
      // redesign, so they share one recoverable-history surface.
      expect(screen.getByTestId("tab-count-archive")).toHaveTextContent("7");
    });
  });

  // RQ-5: LLM-only badge.
  describe("LLM-only badge", () => {
    it("renders the badge when topSignal is LLM and signalCount is 1", () => {
      const llmItem = { ...baseItem, topSignalType: "llm_semantic_support" as const, signalCount: 1 };
      mockUseReviewQueue.mockReturnValue(pageOf([llmItem]));
      renderPage();
      expect(screen.getByTestId("llm-only-badge-match-1")).toBeInTheDocument();
    });

    it("does not render the badge when there are corroborating signals", () => {
      const mixedItem = { ...baseItem, topSignalType: "llm_semantic_support" as const, signalCount: 3 };
      mockUseReviewQueue.mockReturnValue(pageOf([mixedItem]));
      renderPage();
      expect(screen.queryByTestId("llm-only-badge-match-1")).not.toBeInTheDocument();
    });
  });

  // RQ-6: Keyboard shortcuts.
  describe("keyboard shortcuts", () => {
    it("'a' approves the focused row", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).toHaveBeenCalledWith(
        { matchId: "match-1" },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });

    it("'d' defers the focused row", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.keyDown(document, { key: "d" });

      expect(mockDeferMutate).toHaveBeenCalled();
    });

    it("'j' moves focus down then 'a' approves the second row", () => {
      const second = { ...baseItem, matchId: "match-2", docSource: { ...baseItem.docSource, id: "ds-2" } };
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem, second]));
      renderPage();

      fireEvent.keyDown(document, { key: "j" });
      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).toHaveBeenCalledWith(
        { matchId: "match-2" },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });

    it("ArrowDown is an alias for 'j'", () => {
      const second = { ...baseItem, matchId: "match-2", docSource: { ...baseItem.docSource, id: "ds-2" } };
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem, second]));
      renderPage();

      fireEvent.keyDown(document, { key: "ArrowDown" });
      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).toHaveBeenCalledWith(
        { matchId: "match-2" },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });

    it("ArrowUp is an alias for 'k'", () => {
      const second = { ...baseItem, matchId: "match-2", docSource: { ...baseItem.docSource, id: "ds-2" } };
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem, second]));
      renderPage();

      fireEvent.keyDown(document, { key: "ArrowDown" });
      fireEvent.keyDown(document, { key: "ArrowUp" });
      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).toHaveBeenCalledWith(
        { matchId: "match-1" },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });

    it("Enter opens the evidence drawer for the focused row", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });
      renderPage();

      fireEvent.keyDown(document, { key: "Enter" });

      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();
    });

    it("Escape closes the drawer when one is open", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });
      renderPage();

      fireEvent.keyDown(document, { key: "Enter" });
      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });

      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("'?' opens the keyboard help dialog", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.keyDown(document, { key: "?" });

      expect(screen.getByTestId("keyboard-help-dialog")).toBeInTheDocument();
    });

    it("shortcuts are disabled while the reject dialog is open", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("reject-match-1"));
      // Dialog open: 'a' must NOT trigger approve.
      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).not.toHaveBeenCalled();
    });
  });

  // RQ-7 / RB-1: Toast undo affordance.
  // Approve and Reject toasts no longer carry Undo — both lead to HUMAN_LOCKED
  // statuses (confirmed/rejected) that defer.mutate cannot flip back.
  // Pre-RA-4 the dishonesty was silent; post-RA-4 the optimistic patch made it
  // visibly flicker. Defer Undo stays — revive (RA-2) is the real backend path.
  describe("toast undo", () => {
    it("approve toast does NOT carry an Undo action (RB-1)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("approve-match-1"));
      const onSuccess = mockApproveMutate.mock.calls[0][1].onSuccess;
      onSuccess();

      const toastArgs = mockToast.mock.calls[0][0];
      expect(toastArgs.title).toBe("Approved");
      expect(toastArgs.action).toBeUndefined();
    });

    it("reject toast does NOT carry an Undo action (RB-1)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("reject-match-1"));
      fireEvent.click(screen.getByTestId("reject-preset-wrong-target"));
      fireEvent.click(screen.getByTestId("reject-submit"));
      const onSuccess = mockRejectMutate.mock.calls[0][1].onSuccess;
      onSuccess();

      const toastArgs = mockToast.mock.calls[0][0];
      expect(toastArgs.title).toBe("Rejected");
      expect(toastArgs.action).toBeUndefined();
    });

    // RA-2: Defer is the most-likely-to-be-misclick action (single-key 'd'
    // shortcut, no confirm dialog). Undo flips deferred → needs_review via
    // reviveMatch so accidental defers aren't a one-way trip.
    it("defer toast carries an Undo action that fires revive", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("defer-match-1"));
      const onSuccess = mockDeferMutate.mock.calls[0][1].onSuccess;
      onSuccess();

      const toastArgs = mockToast.mock.calls[0][0];
      expect(toastArgs.title).toBe("Deferred");

      const { getByTestId } = render(toastArgs.action);
      fireEvent.click(getByTestId("toast-undo-defer"));

      expect(mockReviveMutate).toHaveBeenCalledWith(
        { matchId: "match-1", reason: "undo" },
        expect.objectContaining({ onError: expect.any(Function) }),
      );
    });
  });

  // RQ-9: Sanitized error mapping.
  describe("sanitized error mapping", () => {
    it("maps known backend code 'unauthorized' to user copy", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("approve-match-1"));
      const onError = mockApproveMutate.mock.calls[0][1].onError;
      onError({ message: "unauthorized" });

      const lastToast = mockToast.mock.calls.at(-1)![0];
      expect(lastToast.description).toBe("You don't have permission to act on this match.");
      expect(lastToast.variant).toBe("destructive");
    });

    it("falls back when the error message does not match a known code", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("approve-match-1"));
      const onError = mockApproveMutate.mock.calls[0][1].onError;
      onError({ message: "weird internal text" });

      const lastToast = mockToast.mock.calls.at(-1)![0];
      expect(lastToast.description).toBe("Could not approve this match.");
    });
  });

  // RQ-1: row click opens MatchEvidencePanel in a right-side drawer.
  describe("evidence drawer", () => {
    it("clicking a row opens the drawer and renders the evidence panel", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("queue-row-match-1"));

      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();
      expect(screen.getByTestId("match-evidence-panel")).toBeInTheDocument();
    });

    it("clicking an action button does not open the drawer (stopPropagation)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

      renderPage();
      fireEvent.click(screen.getByTestId("approve-match-1"));

      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
      expect(mockApproveMutate).toHaveBeenCalled();
    });

    it("pressing Escape closes the drawer", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });

      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("clicking the backdrop closes the drawer", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));

      fireEvent.click(screen.getByTestId("match-drawer-backdrop"));

      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("clicking the X button closes the drawer", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));

      fireEvent.click(screen.getByTestId("match-drawer-close"));

      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("approving from the drawer fires the approve mutation with the match id", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-approve"));

      expect(mockApproveMutate).toHaveBeenCalledWith(
        { matchId: "match-1" },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });

    // RB-2: drawer-initiated mutations now route through the page's handler so
    // they share the toast + per-row pending pipeline. onSuccess fires the toast
    // and dismisses the drawer; onError leaves the drawer open and surfaces a
    // destructive toast so the reviewer can retry without re-navigating.
    it("approving from the drawer shows a toast and closes the drawer on success (RB-2)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();

      fireEvent.click(screen.getByTestId("action-approve"));
      const onSuccess = mockApproveMutate.mock.calls[0][1].onSuccess;
      act(() => onSuccess());

      const toastArgs = mockToast.mock.calls.at(-1)![0];
      expect(toastArgs.title).toBe("Approved");
      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("deferring from the drawer shows a toast and closes the drawer on success (RB-2)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-defer"));
      const onSuccess = mockDeferMutate.mock.calls[0][1].onSuccess;
      act(() => onSuccess());

      const toastArgs = mockToast.mock.calls.at(-1)![0];
      expect(toastArgs.title).toBe("Deferred");
      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("a failed approve from the drawer keeps the drawer open and shows a destructive toast (RB-2)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-approve"));
      const onError = mockApproveMutate.mock.calls[0][1].onError;
      act(() => onError({ message: "conflict" }));

      const toastArgs = mockToast.mock.calls.at(-1)![0];
      expect(toastArgs.title).toBe("Approve failed");
      expect(toastArgs.variant).toBe("destructive");
      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();
    });

    // RB-3: drawer shares per-row pending with the page. A row click that locks
    // pendingMatchId must also disable the drawer's actions for that same row,
    // so opening the drawer mid-flight can't double-dispatch.
    it("drawer actions are disabled while the row's mutation is in flight (RB-3)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: baseEvidence, isLoading: false, error: null });

      renderPage();

      // Lock pendingMatchId via a row click first.
      fireEvent.click(screen.getByTestId("approve-match-1"));
      expect(screen.getByTestId("approve-match-1")).toBeDisabled();

      // Now open the drawer for the same row mid-flight.
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      expect(screen.getByTestId("action-approve")).toBeDisabled();
      expect(screen.getByTestId("action-reject")).toBeDisabled();
      expect(screen.getByTestId("action-defer")).toBeDisabled();

      // Drive onSettled — both row and drawer re-enable.
      const onSettled = mockApproveMutate.mock.calls[0][1].onSettled;
      act(() => onSettled());

      expect(screen.getByTestId("action-approve")).not.toBeDisabled();
      expect(screen.getByTestId("action-reject")).not.toBeDisabled();
      expect(screen.getByTestId("action-defer")).not.toBeDisabled();
    });

    it("renders a loading state while the evidence is being fetched", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: true, error: null });

      renderPage();
      fireEvent.click(screen.getByTestId("queue-row-match-1"));

      expect(screen.getByTestId("match-drawer-loading")).toBeInTheDocument();
    });

    // P2.2 — drawer-only Re-open path. Clicking Re-open dispatches
    // useUnconfirmMatch with the match id, fires a "Re-opened for review"
    // toast on success, and dismisses the drawer. There is intentionally no
    // row-level button — confirmed remains visually terminal in the queue.
    it("re-opening a confirmed match from the drawer dispatches useUnconfirmMatch with the match id", () => {
      const confirmedItem = { ...baseItem, status: "confirmed" as const };
      const confirmedEvidence = { ...baseEvidence, status: "confirmed" as const };
      mockUseReviewQueue.mockReturnValue(pageOf([confirmedItem]));
      mockUseMatchEvidence.mockReturnValue({
        data: confirmedEvidence,
        isLoading: false,
        error: null,
      });

      renderPage("/dashboard/review?status=trusted");
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-unconfirm"));

      expect(mockUnconfirmMutate).toHaveBeenCalledWith(
        { matchId: "match-1", reason: "unconfirm" },
        expect.objectContaining({
          onSuccess: expect.any(Function),
          onError: expect.any(Function),
          onSettled: expect.any(Function),
        }),
      );
    });

    it("re-opening from the drawer fires a 'Re-opened for review' toast and closes the drawer on success", () => {
      const confirmedItem = { ...baseItem, status: "confirmed" as const };
      const confirmedEvidence = { ...baseEvidence, status: "confirmed" as const };
      mockUseReviewQueue.mockReturnValue(pageOf([confirmedItem]));
      mockUseMatchEvidence.mockReturnValue({
        data: confirmedEvidence,
        isLoading: false,
        error: null,
      });

      renderPage("/dashboard/review?status=trusted");
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-unconfirm"));

      const onSuccess = mockUnconfirmMutate.mock.calls[0][1].onSuccess;
      act(() => onSuccess());

      const toastArgs = mockToast.mock.calls.at(-1)![0];
      expect(toastArgs.title).toBe("Re-opened for review");
      expect(toastArgs.description).toBe("Payments API Reference");
      expect(screen.queryByTestId("match-drawer")).not.toBeInTheDocument();
    });

    it("a failed re-open keeps the drawer open and shows a destructive toast", () => {
      const confirmedItem = { ...baseItem, status: "confirmed" as const };
      const confirmedEvidence = { ...baseEvidence, status: "confirmed" as const };
      mockUseReviewQueue.mockReturnValue(pageOf([confirmedItem]));
      mockUseMatchEvidence.mockReturnValue({
        data: confirmedEvidence,
        isLoading: false,
        error: null,
      });

      renderPage("/dashboard/review?status=trusted");
      fireEvent.click(screen.getByTestId("queue-row-match-1"));
      fireEvent.click(screen.getByTestId("action-unconfirm"));

      const onError = mockUnconfirmMutate.mock.calls[0][1].onError;
      act(() => onError({ message: "conflict" }));

      const toastArgs = mockToast.mock.calls.at(-1)![0];
      expect(toastArgs.title).toBe("Re-open failed");
      expect(toastArgs.variant).toBe("destructive");
      expect(screen.getByTestId("match-drawer")).toBeInTheDocument();
    });
  });

  // NR-2: URL drives the active tab so the Freshness "needs review" badge can
  // deep-link to a specific bucket and browser back/forward replays naturally.
  describe("URL-driven status tab", () => {
    it("opens directly on the bucket named in ?status= (raw enum value)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=confirmed");
      // API still receives the raw status — the chip narrows the view, the
      // active tab (Trusted) is derived.
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "confirmed", page: 1, pageSize: 50 }),
      );
    });

    it("falls back to the Open tab when ?status= is unknown", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=banana");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "open", page: 1, pageSize: 50 }),
      );
    });

    // ?status=needs_review and ?status=unmapped are first-class Open sub-filter
    // chip URLs. The page lands on the Open tab with the corresponding chip
    // selected; the API receives the raw status. Old bookmarks land on the
    // narrowed view (which is what the user originally intended).
    it("?status=needs_review opens the Open tab with the Needs review chip active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=needs_review");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "needs_review", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-filter-needs_review")).toHaveAttribute("data-active", "true");
    });

    it("?status=unmapped opens the Open tab with the Unmapped chip active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=unmapped");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "unmapped", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-filter-unmapped")).toHaveAttribute("data-active", "true");
    });

    it("clicking a tab updates the URL search param", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Trusted"));
      expect(lastSearch).toBe("?status=trusted");
    });
  });

  // Trusted tab is human-locked confirmed-only after the action-flow redesign.
  // auto_linked moved to Open (engine-guess still needs human ratification),
  // so there is no sub-filter — the tab is a single coherent status.
  describe("Trusted tab", () => {
    it("clicking Trusted sets ?status=trusted and queries confirmed only", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Trusted"));
      expect(lastSearch).toBe("?status=trusted");
      expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "trusted", page: 1, pageSize: 50 }),
      );
    });

    it("?status=auto_linked opens the Open tab with the Auto-linked chip active", () => {
      // After the flow redesign, auto_linked belongs to Open. The URL is now a
      // first-class Open sub-filter; the API receives the raw status and the
      // page lands on the Open tab with the matching chip selected.
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=auto_linked");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "auto_linked", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-filter-auto_linked")).toHaveAttribute("data-active", "true");
    });

    it("?status=confirmed lands on the Trusted tab and queries confirmed", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=confirmed");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "confirmed", page: 1, pageSize: 50 }),
      );
    });

    it("Trusted has no sub-filter — single-status tab needs no chips", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=trusted");
      expect(screen.queryByTestId("trusted-subfilter")).not.toBeInTheDocument();
    });

    it("renders 'No trusted matches yet.' when the bucket is empty", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=trusted");
      expect(screen.getByText(/No trusted matches yet/i)).toBeInTheDocument();
    });
  });

  // H3: Rejected + Deferred collapsed into a single Archive tab. Both are
  // terminal in this codebase (deferred is HUMAN_LOCKED; no resurface job),
  // so they share an audit-only surface with an inner sub-filter.
  describe("Archive tab", () => {
    // P2.3 — clicking Archive defaults to the Deferred chip rather than the
    // aggregated bucket. Deferred is the more recoverable side of archive (a
    // reviewer who snoozed something is more likely to come back than one who
    // rejected). The aggregated rejected+deferred view stays reachable by
    // toggling the active Deferred chip off — see the next test.
    it("clicking Archive sets ?status=deferred and queries the deferred bucket", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Archive"));
      expect(lastSearch).toBe("?status=deferred");
      expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "deferred", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("archive-filter-deferred")).toHaveAttribute("data-active", "true");
    });

    it("toggling the Deferred chip off lands on the aggregated archive view", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=deferred");
      // Click the active Deferred chip → toggles back to the parent ?status=archive.
      fireEvent.click(screen.getByTestId("archive-filter-deferred"));
      expect(lastSearch).toBe("?status=archive");
    });

    it("legacy ?status=archive deep link still opens the aggregated view (no auto-redirect)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=archive");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "archive", page: 1, pageSize: 50 }),
      );
      // Aggregated view = no chip selected.
      expect(screen.getByTestId("archive-filter-rejected")).not.toHaveAttribute("data-active");
      expect(screen.getByTestId("archive-filter-deferred")).not.toHaveAttribute("data-active");
    });

    it("legacy ?status=rejected opens Archive tab with Rejected sub-filter active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=rejected");
      // API still gets the raw status — the chip narrows the view, not the URL.
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "rejected", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("archive-subfilter")).toBeInTheDocument();
      expect(screen.getByTestId("archive-filter-rejected")).toHaveAttribute("data-active", "true");
    });

    it("legacy ?status=deferred opens Archive tab with Deferred sub-filter active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=deferred");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "deferred", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("archive-filter-deferred")).toHaveAttribute("data-active", "true");
    });

    it("clicking the Rejected sub-filter narrows the URL to ?status=rejected", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=archive");
      fireEvent.click(screen.getByTestId("archive-filter-rejected"));
      expect(lastSearch).toBe("?status=rejected");
    });

    it("Archive sub-filter is hidden on non-archive tabs", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      expect(screen.queryByTestId("archive-subfilter")).not.toBeInTheDocument();
    });

    it("renders 'No archived decisions yet.' when the bucket is empty", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=archive");
      expect(screen.getByText(/No archived decisions yet/i)).toBeInTheDocument();
    });
  });

  // Open tab sub-filter — splits Open into Needs review | Auto-linked | Unmapped
  // chips. Mirrors the Archive sub-filter contract: clicking a chip narrows the
  // URL to that raw status; clicking the active chip toggles back to the
  // aggregated ?status=open view. Backend list endpoint accepts the raw status
  // values directly (matches.ts:127).
  describe("Open tab sub-filter", () => {
    it("renders the three chips on the Open tab", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      expect(screen.getByTestId("open-subfilter")).toBeInTheDocument();
      expect(screen.getByTestId("open-filter-needs_review")).toBeInTheDocument();
      expect(screen.getByTestId("open-filter-auto_linked")).toBeInTheDocument();
      expect(screen.getByTestId("open-filter-unmapped")).toBeInTheDocument();
    });

    it("aggregated ?status=open leaves all chips inactive", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=open");
      expect(screen.getByTestId("open-filter-needs_review")).not.toHaveAttribute("data-active");
      expect(screen.getByTestId("open-filter-auto_linked")).not.toHaveAttribute("data-active");
      expect(screen.getByTestId("open-filter-unmapped")).not.toHaveAttribute("data-active");
    });

    it("clicking the Needs review chip narrows the URL to ?status=needs_review and refetches", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByTestId("open-filter-needs_review"));
      expect(lastSearch).toBe("?status=needs_review");
      expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "needs_review", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-filter-needs_review")).toHaveAttribute("data-active", "true");
    });

    it("?status=auto_linked deep link opens Open tab with Auto-linked chip active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=auto_linked");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "auto_linked", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-subfilter")).toBeInTheDocument();
      expect(screen.getByTestId("open-filter-auto_linked")).toHaveAttribute("data-active", "true");
    });

    it("?status=unmapped deep link opens Open tab with Unmapped chip active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=unmapped");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "unmapped", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("open-filter-unmapped")).toHaveAttribute("data-active", "true");
    });

    it("toggling the active chip off lands back on the aggregated ?status=open view", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=needs_review");
      fireEvent.click(screen.getByTestId("open-filter-needs_review"));
      expect(lastSearch).toBe("?status=open");
    });

    it("Open sub-filter is hidden on Trusted and Archive tabs", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=trusted");
      expect(screen.queryByTestId("open-subfilter")).not.toBeInTheDocument();
    });

    it("renders chip-specific empty state when a narrowed Open bucket is empty", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=auto_linked");
      expect(screen.getByTestId("open-filter-empty")).toBeInTheDocument();
    });
  });

  // Free-text search — URL-driven q param, server-side pushdown via the hook.
  // Mirrors the Freshness toolbar UX (Search icon, Clear button, "/" hint kbd)
  // but with debounced URL writes instead of TanStack Table client filtering.
  describe("search (q param)", () => {
    it("forwards ?q=foo from the URL into the hook", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?q=payments");

      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "open", q: "payments" }),
      );
    });

    it("seeds the input with the current q from the URL", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?q=auth");

      const input = screen.getByTestId("review-search-input") as HTMLInputElement;
      expect(input.value).toBe("auth");
    });

    it("debounces typing into a URL update and refetches with the trimmed q", () => {
      vi.useFakeTimers();
      try {
        mockUseReviewQueue.mockReturnValue(pageOf([]));
        renderPage();

        const input = screen.getByTestId("review-search-input");
        fireEvent.change(input, { target: { value: "  pay " } });

        // No URL write before debounce expires.
        expect(lastSearch).not.toContain("q=");

        act(() => {
          vi.advanceTimersByTime(300);
        });

        // URL gets the trimmed value; hook is called with q="pay".
        expect(lastSearch).toContain("q=pay");
        expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
          expect.objectContaining({ q: "pay", page: 1 }),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("Clear button empties the input and removes q from the URL", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?q=foo");

      fireEvent.click(screen.getByTestId("review-search-clear"));

      const input = screen.getByTestId("review-search-input") as HTMLInputElement;
      expect(input.value).toBe("");
      expect(lastSearch).not.toContain("q=");
    });

    it("/ keyboard shortcut focuses the search input", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      // Simulate the page-level "/" handler (fires only when target is not an
      // INPUT/TEXTAREA — i.e., the user is on the table, not already typing).
      fireEvent.keyDown(document.body, { key: "/" });

      const input = screen.getByTestId("review-search-input");
      expect(input).toHaveFocus();
    });

    it("preserves q when switching tabs", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?q=auth");

      fireEvent.click(screen.getByText("Trusted"));

      expect(lastSearch).toContain("status=trusted");
      expect(lastSearch).toContain("q=auth");
    });

    it("renders the no-results empty state when q matches nothing", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?q=banana");

      // The q-specific empty state takes precedence over inbox-zero / generic.
      expect(screen.queryByTestId("inbox-zero")).not.toBeInTheDocument();
      const empty = screen.getByTestId("search-no-results");
      expect(empty).toHaveTextContent(/No matches for/i);
      expect(empty).toHaveTextContent("banana");
    });
  });

  // The primary verb is "Approve" across both reviewable statuses — the status
  // badge already conveys engine posture (Auto-linked vs Needs review), and
  // splitting the action verb only added cognitive load without changing what
  // the button does (PUT /approve, status → confirmed, toast "Approved").
  describe("primary action label parity", () => {
    it("reads 'Approve' on auto_linked rows", () => {
      const autoLinked = { ...baseItem, status: "auto_linked" as const };
      mockUseReviewQueue.mockReturnValue(pageOf([autoLinked]));
      renderPage("/dashboard/review?status=open");

      const button = screen.getByTestId("approve-match-1");
      expect(button).toHaveTextContent("Approve");
      expect(button).not.toHaveTextContent("Confirm");
    });

    it("reads 'Approve' on needs_review rows", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      const button = screen.getByTestId("approve-match-1");
      expect(button).toHaveTextContent("Approve");
    });
  });

  // P2.4 — icon-only buttons keep the keyboard-shortcut string in both their
  // visual tooltip (Radix) and aria-label (screen readers). The Radix tooltip
  // text isn't in the DOM until hovered, so this test only asserts the
  // accessible name; the tooltip-content wiring is covered by the
  // confidence-specific tooltip test below (which exercises the actual
  // hover-rendered content).
  describe("aria-label parity on icon-only buttons", () => {
    it("Reject button announces the shortcut via aria-label", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();
      const button = screen.getByTestId("reject-match-1");
      expect(button).toHaveAttribute("aria-label", "Reject match (r)");
    });

    it("Defer button announces the shortcut via aria-label", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();
      const button = screen.getByTestId("defer-match-1");
      expect(button).toHaveAttribute("aria-label", "Defer match (d)");
    });
  });

  // RA-3: per-row pending state. A single in-flight mutation must NOT lock the
  // entire visible page — only the row whose request is on the wire disables
  // and shows a spinner. Mock mutate captures the options without invoking any
  // callback, so the pending flag stays set until we drive `onSettled` ourselves
  // — exactly the shape of a slow network round-trip.
  describe("per-row pending", () => {
    const second = {
      ...baseItem,
      matchId: "match-2",
      docSource: { ...baseItem.docSource, id: "ds-2", title: "Auth API Reference" },
    };

    it("only the row whose mutation is in flight is disabled; other rows stay clickable", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem, second]));
      renderPage();

      fireEvent.click(screen.getByTestId("approve-match-1"));

      // Row 1: disabled + spinner replaces the check icon.
      expect(screen.getByTestId("approve-match-1")).toBeDisabled();
      expect(screen.getByTestId("reject-match-1")).toBeDisabled();
      expect(screen.getByTestId("defer-match-1")).toBeDisabled();
      expect(screen.getByTestId("approve-pending-match-1")).toBeInTheDocument();

      // Row 2: still actionable — reviewer can keep triaging.
      expect(screen.getByTestId("approve-match-2")).not.toBeDisabled();
      expect(screen.getByTestId("reject-match-2")).not.toBeDisabled();
      expect(screen.getByTestId("defer-match-2")).not.toBeDisabled();
      expect(screen.queryByTestId("approve-pending-match-2")).not.toBeInTheDocument();
    });

    it("resolving the mutation re-enables the row's buttons", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.click(screen.getByTestId("approve-match-1"));
      expect(screen.getByTestId("approve-match-1")).toBeDisabled();

      // Drive the React Query callback the real mutation would fire on settle.
      const onSettled = mockApproveMutate.mock.calls[0][1].onSettled;
      act(() => {
        onSettled();
      });

      expect(screen.getByTestId("approve-match-1")).not.toBeDisabled();
      expect(screen.queryByTestId("approve-pending-match-1")).not.toBeInTheDocument();
    });

    it("'a' shortcut on a focused row already in flight does not double-dispatch", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      // First approve via click locks the row's buttons.
      fireEvent.click(screen.getByTestId("approve-match-1"));
      expect(mockApproveMutate).toHaveBeenCalledTimes(1);

      // Pressing 'a' again on the same focused-and-pending row is a no-op —
      // panicked double-tap should not send a second request.
      fireEvent.keyDown(document, { key: "a" });
      expect(mockApproveMutate).toHaveBeenCalledTimes(1);
    });
  });

  // RA-1: After the action-flow redesign, confirmed is the only status that
  // renders an empty `—` cell — every other status surfaces a button (Restore
  // for archive, Assign+Reject+Defer for unmapped, Approve/Confirm trio for
  // needs_review/auto_linked). The empty-cell tooltip still explains why
  // confirmed is read-only.
  describe("non-actionable row tooltip", () => {
    it("'confirmed' row renders the empty cell with no action buttons", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-confirmed", status: "confirmed" as const }]),
      );
      renderPage("/dashboard/review?status=trusted");
      // The empty cell wires a Radix Tooltip explaining "Already confirmed by
      // a reviewer." — the content text isn't in the DOM until hover, so the
      // assertion focuses on the cell being rendered + no action buttons.
      expect(screen.getByTestId("row-actions-empty-m-confirmed")).toBeInTheDocument();
      expect(screen.queryByTestId("approve-m-confirmed")).not.toBeInTheDocument();
      expect(screen.queryByTestId("reject-m-confirmed")).not.toBeInTheDocument();
      expect(screen.queryByTestId("defer-m-confirmed")).not.toBeInTheDocument();
    });

    it("'rejected' row renders a Restore button (recoverable history)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-rejected", status: "rejected" as const }]),
      );
      renderPage("/dashboard/review?status=archive");
      expect(screen.getByTestId("restore-m-rejected")).toBeInTheDocument();
      expect(screen.queryByTestId("row-actions-empty-m-rejected")).not.toBeInTheDocument();
    });

    it("'deferred' row renders a Restore button (recoverable history)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-deferred", status: "deferred" as const }]),
      );
      renderPage("/dashboard/review?status=archive");
      expect(screen.getByTestId("restore-m-deferred")).toBeInTheDocument();
      expect(screen.queryByTestId("row-actions-empty-m-deferred")).not.toBeInTheDocument();
    });

    it("'unmapped' row renders Assign + Reject + Defer (no target, but reviewer can dismiss)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-unmapped", status: "unmapped" as const, target: null }]),
      );
      renderPage();
      expect(screen.getByTestId("assign-m-unmapped")).toBeInTheDocument();
      expect(screen.getByTestId("reject-m-unmapped")).toBeInTheDocument();
      expect(screen.getByTestId("defer-m-unmapped")).toBeInTheDocument();
      expect(screen.queryByTestId("row-actions-empty-m-unmapped")).not.toBeInTheDocument();
    });
  });

  // P1-Restore + P2-Assign behaviors. Pins the wiring between the new row
  // buttons and the mutation hooks/toasts. Without these, the click handler
  // can silently regress (wrong reason, wrong toast copy, missing pending-id
  // gating) without breaking any other test.
  describe("Restore button (Archive)", () => {
    it("dispatches useReviveMatch with the match id and a 'restore' reason", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-rejected", status: "rejected" as const }]),
      );
      renderPage("/dashboard/review?status=archive");

      fireEvent.click(screen.getByTestId("restore-m-rejected"));

      expect(mockReviveMutate).toHaveBeenCalledWith(
        { matchId: "m-rejected", reason: "restore" },
        expect.objectContaining({
          onSuccess: expect.any(Function),
          onError: expect.any(Function),
          onSettled: expect.any(Function),
        }),
      );
    });

    it("'u' keyboard shortcut restores the focused archive row (deferred too, not just rejected)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-deferred", status: "deferred" as const }]),
      );
      renderPage("/dashboard/review?status=archive");

      fireEvent.keyDown(document, { key: "u" });

      expect(mockReviveMutate).toHaveBeenCalledWith(
        { matchId: "m-deferred", reason: "restore" },
        expect.any(Object),
      );
    });

    it("'u' is a no-op on non-archive rows — a focused needs_review row should not revive", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      fireEvent.keyDown(document, { key: "u" });

      expect(mockReviveMutate).not.toHaveBeenCalled();
    });

    it("Restore success toast announces the doc title so the reviewer can confirm at a glance", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-rejected", status: "rejected" as const }]),
      );
      mockReviveMutate.mockImplementation(
        (_vars: unknown, opts: { onSuccess?: () => void }) => opts?.onSuccess?.(),
      );
      renderPage("/dashboard/review?status=archive");

      fireEvent.click(screen.getByTestId("restore-m-rejected"));

      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Restored",
          description: "Payments API Reference",
        }),
      );
    });
  });

  // P3 — inline rejection/defer reason preview on Archive rows. Pins that the
  // reason renders alongside the doc title only on rejected/deferred rows, with
  // a full-text title= for long reasons. Without these, the preview can silently
  // regress to leaking onto Open/Trusted rows or vanish from Archive entirely.
  describe("inline decision reason preview (Archive)", () => {
    it("renders the latest decision reason under the doc title on a rejected row", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([
          {
            ...baseItem,
            matchId: "m-rejected",
            status: "rejected" as const,
            lastDecisionReason: "Duplicate of acme/api#42",
          },
        ]),
      );
      renderPage("/dashboard/review?status=archive");

      const reason = screen.getByTestId("archive-reason-m-rejected");
      expect(reason).toBeInTheDocument();
      expect(reason).toHaveTextContent("Duplicate of acme/api#42");
      // The full reason is rendered inside the wrapping Radix Tooltip so
      // long, truncated reasons remain recoverable on hover. Tooltip
      // content is portal-mounted only when the trigger is hovered, so
      // assert that the trigger is wrapped in a tooltip.
      expect(reason.closest("[data-state]")).not.toBeNull();
    });

    it("renders the reason on a deferred row too — both archive statuses are previewed", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([
          {
            ...baseItem,
            matchId: "m-deferred",
            status: "deferred" as const,
            lastDecisionReason: "Waiting on the platform team",
          },
        ]),
      );
      renderPage("/dashboard/review?status=archive");

      expect(screen.getByTestId("archive-reason-m-deferred")).toHaveTextContent(
        "Waiting on the platform team",
      );
    });

    it("does not render the preview when lastDecisionReason is null (e.g. legacy archive row with no log)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([
          {
            ...baseItem,
            matchId: "m-rejected",
            status: "rejected" as const,
            lastDecisionReason: null,
          },
        ]),
      );
      renderPage("/dashboard/review?status=archive");

      expect(screen.queryByTestId("archive-reason-m-rejected")).not.toBeInTheDocument();
    });

    // Non-archive rows may carry a reason too (e.g. an old edit reason) but the
    // preview is intentionally archive-specific reviewer context. Surfacing it
    // on confirmed/needs_review/auto_linked/unmapped rows would be noise.
    it.each([
      ["needs_review"] as const,
      ["auto_linked"] as const,
      ["unmapped"] as const,
      ["confirmed"] as const,
    ])("does not render the preview on %s rows even when a reason is set", (status) => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([
          {
            ...baseItem,
            matchId: `m-${status}`,
            status,
            lastDecisionReason: "stale reason from a prior decision",
          },
        ]),
      );
      renderPage(
        status === "confirmed"
          ? "/dashboard/review?status=trusted"
          : "/dashboard/review",
      );

      expect(screen.queryByTestId(`archive-reason-m-${status}`)).not.toBeInTheDocument();
    });
  });

  describe("Assign button (Open / unmapped)", () => {
    it("clicking Assign opens the evidence drawer for the unmapped row", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-unmapped", status: "unmapped" as const, target: null }]),
      );
      // The drawer reads useMatchEvidence(matchId) once a row is selected.
      mockUseMatchEvidence.mockReturnValue({
        data: {
          matchId: "m-unmapped",
          status: "unmapped",
          target: null,
          signals: [],
          freshness: null,
        },
        isLoading: false,
        error: null,
      });

      renderPage();

      // Drawer is closed before the click.
      expect(screen.queryByTestId("match-evidence-panel")).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("assign-m-unmapped"));

      // Drawer opens; the panel renders with the unmapped status.
      const panel = screen.getByTestId("match-evidence-panel");
      expect(panel).toBeInTheDocument();
      expect(panel).toHaveAttribute("data-match-status", "unmapped");
    });

    it("'a' keyboard shortcut on a focused unmapped row opens the drawer (Assign), not approve", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-unmapped", status: "unmapped" as const, target: null }]),
      );
      mockUseMatchEvidence.mockReturnValue({
        data: {
          matchId: "m-unmapped",
          status: "unmapped",
          target: null,
          signals: [],
          freshness: null,
        },
        isLoading: false,
        error: null,
      });

      renderPage();
      fireEvent.keyDown(document, { key: "a" });

      // Approve is nonsensical for unmapped (no target). The shortcut routes
      // to the drawer where the reviewer can pick a target.
      expect(mockApproveMutate).not.toHaveBeenCalled();
      expect(screen.getByTestId("match-evidence-panel")).toBeInTheDocument();
    });

    // P2.5 — Assign uses the Edit mutation (drawer flow) and shares the
    // single-slot pendingMatchId with Approve / Restore. While the row's edit
    // is in flight, the button must show the same Loader2 spinner pattern so
    // the three primary actions read as one family.
    it("renders an assign-pending spinner while the edit mutation is in flight", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-unmapped", status: "unmapped" as const, target: null }]),
      );
      mockUseMatchEvidence.mockReturnValue({
        data: {
          matchId: "m-unmapped",
          status: "unmapped",
          target: null,
          signals: [],
          freshness: null,
        },
        isLoading: false,
        error: null,
      });

      renderPage();
      // Open the drawer; for unmapped, EditButton auto-opens its form
      // (autoOpen=true), so we can fill and submit immediately.
      fireEvent.click(screen.getByTestId("assign-m-unmapped"));
      fireEvent.change(screen.getByTestId("edit-id"), { target: { value: "repo-99" } });
      fireEvent.submit(screen.getByTestId("edit-form"));

      // Mock useEditMatch retains options without invoking onSettled, so the
      // row stays pending. The Assign button replaces Sparkles with Loader2.
      expect(screen.getByTestId("assign-pending-m-unmapped")).toBeInTheDocument();
      expect(screen.getByTestId("assign-m-unmapped")).toBeDisabled();
    });
  });

  // Weak-confidence demotion: the engine's score below the needs_review tier
  // (or null) means there's no positive signal to ratify. The row's primary
  // action becomes Assign — a reviewer must pick a target deliberately rather
  // than rubber-stamping a guess the engine itself isn't confident about.
  describe("weak confidence forces Assign over Approve", () => {
    it("renders Assign instead of Approve on a needs_review row with score < 40", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-weak", status: "needs_review" as const, score: 30 }]),
      );
      renderPage();
      expect(screen.getByTestId("assign-m-weak")).toBeInTheDocument();
      expect(screen.queryByTestId("approve-m-weak")).not.toBeInTheDocument();
    });

    it("renders Assign instead of Approve on an auto_linked row with weak score", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-weak-auto", status: "auto_linked" as const, score: 25 }]),
      );
      renderPage();
      expect(screen.getByTestId("assign-m-weak-auto")).toBeInTheDocument();
      expect(screen.queryByTestId("approve-m-weak-auto")).not.toBeInTheDocument();
    });

    it("renders Assign when the score is null (no positive evidence to ratify)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-noscore", status: "needs_review" as const, score: null }]),
      );
      renderPage();
      expect(screen.getByTestId("assign-m-noscore")).toBeInTheDocument();
      expect(screen.queryByTestId("approve-m-noscore")).not.toBeInTheDocument();
    });

    it("still renders Approve on a needs_review row with borderline score (>= 40)", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-border", status: "needs_review" as const, score: 55 }]),
      );
      renderPage();
      expect(screen.getByTestId("approve-m-border")).toBeInTheDocument();
      expect(screen.queryByTestId("assign-m-border")).not.toBeInTheDocument();
    });

    it("demotes a non-unmapped weak (<40) row from Approve to Assign", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-weak", status: "needs_review" as const, score: 30 }]),
      );
      renderPage();
      // weak confidence on needs_review shows Assign instead of Approve;
      // the conditional tooltip content ("Weak confidence — …" vs the
      // unmapped "Assign a target …") lives inside <TooltipContent> and is
      // portal-mounted only on hover, so the source-level conditional is
      // exercised but not asserted in this unit test.
      expect(screen.getByTestId("assign-m-weak")).toBeInTheDocument();
      expect(screen.queryByTestId("approve-m-weak")).not.toBeInTheDocument();
    });

    it("'a' keyboard shortcut on a focused weak needs_review row routes to Assign, not Approve", () => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: "m-weak", status: "needs_review" as const, score: 20 }]),
      );
      mockUseMatchEvidence.mockReturnValue({
        data: {
          matchId: "m-weak",
          status: "needs_review",
          target: { kind: "repo", id: "repo-1", name: "acme/api", url: "https://github.com/acme/api" },
          signals: [],
          freshness: null,
        },
        isLoading: false,
        error: null,
      });

      renderPage();
      fireEvent.keyDown(document, { key: "a" });

      expect(mockApproveMutate).not.toHaveBeenCalled();
      expect(screen.getByTestId("match-evidence-panel")).toBeInTheDocument();
    });
  });

  // RB-5: paginating to page 2 then approving the last row would leave the
  // reviewer staring at an empty page with only a Prev button. Effect detects
  // the dead-page state (page > 1, items.length === 0) and steps back.
  describe("auto-page-back on empty page (RB-5)", () => {
    it("steps back to page 1 when an optimistic removal empties page 2", () => {
      const buildWrap = () => (
        <TooltipProvider delayDuration={0}>
          <MemoryRouter initialEntries={["/dashboard/review"]}>
            <LocationProbe />
            <ReviewQueuePage />
          </MemoryRouter>
        </TooltipProvider>
      );
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem], { total: 100, hasMore: true }));
      const { rerender } = render(buildWrap());

      fireEvent.click(screen.getByText("Next").closest("button")!);
      // After the click, the most recent useReviewQueue call asks for page 2.
      const afterNext = mockUseReviewQueue.mock.calls.at(-1)![0] as { page: number };
      expect(afterNext.page).toBe(2);

      // Optimistic removal empties the page — mock now returns []. Rerender so
      // the effect sees items.length === 0 && page > 1 and steps back.
      mockUseReviewQueue.mockReturnValue(pageOf([], { total: 0, hasMore: false }));
      rerender(buildWrap());

      // Auto-page-back: the latest call asks for page 1.
      const lastCall = mockUseReviewQueue.mock.calls.at(-1)![0] as { page: number };
      expect(lastCall.page).toBe(1);
    });

    it("does not step back when page 1 is empty (inbox-zero state)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([], { total: 0, hasMore: false }));
      renderPage();

      // Page 1 with no items is the legitimate empty state — never auto-step.
      const lastCall = mockUseReviewQueue.mock.calls.at(-1)![0] as { page: number };
      expect(lastCall.page).toBe(1);
    });
  });

  // ─── Phase 3.5 — Coverage gaps deeplink (spaceId URL param) ──────
  //
  // The ReviewQueuePage now honors a `?spaceId=…` URL param so a
  // click on a triage_backlog row in Coverage gaps lands on a
  // queue scoped to one Confluence space. Regression-pin the URL
  // → hook plumbing + the contextual banner that tells the user
  // why their result set is narrow.

  describe("?spaceId= URL deeplink", () => {
    it("forwards spaceId from the URL to useReviewQueue (so the API filter applies)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage("/dashboard/review?status=unmapped&spaceId=spc-abc");
      const lastCall = mockUseReviewQueue.mock.calls.at(-1)![0] as {
        spaceId?: string;
        status?: string;
      };
      expect(lastCall.spaceId).toBe("spc-abc");
      expect(lastCall.status).toBe("unmapped");
    });

    it("renders the contextual banner when spaceId is present (so the user knows why the queue is narrow)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage("/dashboard/review?spaceId=spc-abc");
      expect(
        screen.getByTestId("review-space-filter-banner"),
      ).toBeInTheDocument();
    });

    it("clicking 'Clear filter' removes spaceId from the URL", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage("/dashboard/review?status=unmapped&spaceId=spc-abc");
      fireEvent.click(screen.getByTestId("review-space-filter-clear"));
      // LocationProbe captures the URL change; spaceId is gone, status preserved.
      expect(lastSearch).not.toContain("spaceId");
      expect(lastSearch).toContain("status=unmapped");
    });

    it("does NOT render the banner when no spaceId is set (avoid empty state on every page load)", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage("/dashboard/review");
      expect(
        screen.queryByTestId("review-space-filter-banner"),
      ).not.toBeInTheDocument();
    });

    it("preserves spaceId when switching tabs (a Coverage-gaps reviewer keeps space scope across Open→Trusted→Archive)", () => {
      // Symmetry with q-preservation. Without this, clicking Trusted
      // while filtered to a space silently widens to all-orgs trusted
      // matches — the banner disappears too, so the reviewer can't
      // even tell what just happened. The banner's Clear button is
      // the only intended exit.
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=unmapped&spaceId=spc-abc");

      fireEvent.click(screen.getByText("Trusted"));

      expect(lastSearch).toContain("status=trusted");
      expect(lastSearch).toContain("spaceId=spc-abc");
    });
  });
});

// S2.4-extension — Viewer role gating on Review queue.
// Row buttons, drawer buttons, and write keyboard shortcuts all hide for
// Viewers. Backend (matches.ts requireRole) is the real gate; this is the UX
// half so the reviewer doesn't click into 403s. Navigation keys (j/k/Enter/?,
// /) stay live so a Viewer can still scroll the queue and open evidence.
describe("ReviewQueuePage — Viewer role gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseQueueSummary.mockReturnValue({
      data: {
        tabs: { open: 1, trusted: 0, archive: 0 },
        buckets: { needs_review: 1, auto_linked: 0, unmapped: 0, confirmed: 0, rejected: 0, deferred: 0 },
      },
    });
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
  });

  function asViewer() {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-viewer",
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Viewer", joinedAt: "2026-05-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
  }

  function asApprover() {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-approver",
        org: { id: "o-1", name: "Acme", clerkOrgId: null },
        membership: { role: "Approver", joinedAt: "2026-05-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
  }

  it("renders the read-only cell instead of row action buttons for Viewer", () => {
    asViewer();
    renderPage();
    expect(screen.getByTestId("row-actions-viewer-match-1")).toBeInTheDocument();
    expect(screen.queryByTestId("approve-match-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reject-match-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("defer-match-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("assign-match-1")).not.toBeInTheDocument();
  });

  it("renders action buttons for Approver (regression guard — the gate is role-conditional)", () => {
    asApprover();
    renderPage();
    expect(screen.queryByTestId("row-actions-viewer-match-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("approve-match-1")).toBeInTheDocument();
    expect(screen.getByTestId("reject-match-1")).toBeInTheDocument();
    expect(screen.getByTestId("defer-match-1")).toBeInTheDocument();
  });

  it("write shortcuts (a/r/d/u) no-op for Viewer", () => {
    asViewer();
    renderPage();
    fireEvent.keyDown(document, { key: "a" });
    fireEvent.keyDown(document, { key: "r" });
    fireEvent.keyDown(document, { key: "d" });
    fireEvent.keyDown(document, { key: "u" });
    expect(mockApproveMutate).not.toHaveBeenCalled();
    expect(mockRejectMutate).not.toHaveBeenCalled();
    expect(mockDeferMutate).not.toHaveBeenCalled();
    expect(mockReviveMutate).not.toHaveBeenCalled();
  });

  it("navigation shortcuts (?, /) still work for Viewer (read-only reviewers can scan)", () => {
    asViewer();
    renderPage();
    // ? opens the keyboard help dialog
    fireEvent.keyDown(document, { key: "?" });
    expect(screen.getByText("Keyboard shortcuts")).toBeInTheDocument();
  });
});
