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

vi.mock("../hooks/useMatchEvidence", () => ({
  useReviewQueue: (opts: unknown) => mockUseReviewQueue(opts),
  useMatchEvidence: (matchId: string | null) => mockUseMatchEvidence(matchId),
  useQueueSummary: () => mockUseQueueSummary(),
  useApproveMatch: () => ({ mutate: mockApproveMutate, isPending: false }),
  useRejectMatch: () => ({ mutate: mockRejectMutate, isPending: false }),
  useDeferMatch: () => ({ mutate: mockDeferMutate, isPending: false }),
  useEditMatch: () => ({ mutate: mockEditMutate, isPending: false }),
  useReviveMatch: () => ({ mutate: mockReviveMutate, isPending: false }),
}));

const mockToast = vi.fn();
vi.mock("../hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import ReviewQueuePage from "../pages/ReviewQueuePage";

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
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <ReviewQueuePage />
    </MemoryRouter>,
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
    // Default: no row selected → useMatchEvidence is called with null and returns idle.
    mockUseMatchEvidence.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mockUseQueueSummary.mockReturnValue({
      data: {
        actionRequired: 0,
        buckets: { needs_review: 0, unmapped: 0, rejected: 0, deferred: 0 },
        trusted: { auto_linked: 0, confirmed: 0 },
      },
    });
  });

  it("requests the Open tab by default and renders a queue row with target + top signal", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    renderPage();

    // "open" is the virtual tab that aggregates needs_review + unmapped on the API side.
    // pageSize: 50 discriminates the main fetch from the per-tab pageSize:1 count fetches.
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
      <MemoryRouter initialEntries={["/dashboard/review"]}>
        <LocationProbe />
        <ReviewQueuePage />
      </MemoryRouter>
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

    it("carries the raw score in the title attribute as a tooltip", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([{ ...baseItem, score: 65 }]));
      renderPage();
      const chip = screen.getByTestId("confidence-chip");
      expect(chip).toHaveAttribute("title", "Score: 65");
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
          actionRequired: 17,
          buckets: { needs_review: 3, unmapped: 14, rejected: 2, deferred: 5 },
          trusted: { auto_linked: 8, confirmed: 4 },
        },
      });
      renderPage();
      // Open tab aggregates needs_review + unmapped via summary.actionRequired.
      expect(screen.getByTestId("tab-count-open")).toHaveTextContent("17");
      // Trusted tab aggregates auto_linked + confirmed (engine-trust + human-trust).
      // Reads from summary.trusted, not buckets, so the action-required total
      // stays clean.
      expect(screen.getByTestId("tab-count-trusted")).toHaveTextContent("12");
      // Archive tab aggregates rejected + deferred — both terminal in this
      // codebase, so they share one audit-history surface.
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
        { matchId: "match-1", reason: "undo defer" },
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
      expect(lastToast.description).toBe("Something went wrong while approving.");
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

    // Backwards-compat: NR-1 (and any saved bookmarks) deep-link to ?status=needs_review
    // or ?status=unmapped. Both must keep working — they now resolve to the Open tab.
    it("redirects legacy ?status=needs_review to the Open tab", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=needs_review");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "open", page: 1, pageSize: 50 }),
      );
    });

    it("redirects legacy ?status=unmapped to the Open tab", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=unmapped");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "open", page: 1, pageSize: 50 }),
      );
    });

    it("clicking a tab updates the URL search param", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Trusted"));
      expect(lastSearch).toBe("?status=trusted");
    });
  });

  // H1: Auto-linked + Confirmed collapsed into a single Trusted tab. Both
  // are FRESHNESS_ELIGIBLE — engine-trust vs. human-trust is provenance, not
  // workspace, so they share one read-only audit surface with an inner
  // sub-filter for the rare case someone wants to see only one or the other.
  describe("Trusted tab", () => {
    it("clicking Trusted sets ?status=trusted and queries the aggregated bucket", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Trusted"));
      expect(lastSearch).toBe("?status=trusted");
      expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "trusted", page: 1, pageSize: 50 }),
      );
    });

    it("legacy ?status=auto_linked opens Trusted tab with Auto-linked sub-filter active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=auto_linked");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "auto_linked", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("trusted-subfilter")).toBeInTheDocument();
      expect(screen.getByTestId("trusted-filter-auto_linked")).toHaveAttribute("data-active", "true");
    });

    it("legacy ?status=confirmed opens Trusted tab with Confirmed sub-filter active", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=confirmed");
      expect(mockUseReviewQueue).toHaveBeenCalledWith(
        expect.objectContaining({ status: "confirmed", page: 1, pageSize: 50 }),
      );
      expect(screen.getByTestId("trusted-filter-confirmed")).toHaveAttribute("data-active", "true");
    });

    it("clicking the Auto-linked sub-filter narrows the URL to ?status=auto_linked", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage("/dashboard/review?status=trusted");
      fireEvent.click(screen.getByTestId("trusted-filter-auto_linked"));
      expect(lastSearch).toBe("?status=auto_linked");
    });

    it("Trusted sub-filter is hidden on non-trusted tabs", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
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
    it("clicking Archive sets ?status=archive and queries the aggregated bucket", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([]));
      renderPage();
      fireEvent.click(screen.getByText("Archive"));
      expect(lastSearch).toBe("?status=archive");
      expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "archive", page: 1, pageSize: 50 }),
      );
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

  // RA-5: row label parity with the drawer. "Approve" reads honestly for
  // needs_review (engine proposed a candidate); "Confirm" reads honestly for
  // auto_linked (engine already linked, reviewer is endorsing). The verb
  // change matters because the action column is the busiest part of the
  // queue and the wrong word makes a high-confidence row look like a fresh
  // candidate to scrutinise.
  describe("auto_linked row Confirm verb", () => {
    it("primary action reads 'Confirm' (not 'Approve') for auto_linked rows", () => {
      const autoLinked = { ...baseItem, status: "auto_linked" as const };
      mockUseReviewQueue.mockReturnValue(pageOf([autoLinked]));
      renderPage("/dashboard/review?status=trusted");

      const button = screen.getByTestId("approve-match-1");
      expect(button).toHaveTextContent("Confirm");
      expect(button).not.toHaveTextContent("Approve");
      expect(button).toHaveAttribute("title", "Confirm match (a)");
    });

    it("primary action keeps 'Approve' for needs_review rows", () => {
      mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
      renderPage();

      const button = screen.getByTestId("approve-match-1");
      expect(button).toHaveTextContent("Approve");
      expect(button).toHaveAttribute("title", "Approve match (a)");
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

  // RA-1: Non-actionable rows (unmapped / confirmed / rejected / deferred)
  // render `—` instead of buttons. Without a tooltip, reviewers see a row with
  // no controls and assume the page is broken. Each non-actionable status now
  // explains itself on hover.
  describe("non-actionable row tooltip", () => {
    it.each([
      { status: "unmapped" as const, expected: "No target to act on. Open the row to assign one." },
      { status: "confirmed" as const, expected: "Already confirmed by a reviewer." },
      { status: "rejected" as const, expected: "Rejected — see the row's drawer for the reason." },
      { status: "deferred" as const, expected: "Deferred — open the row to revive." },
    ])("$status row carries a tooltip explaining why no actions are shown", ({ status, expected }) => {
      mockUseReviewQueue.mockReturnValue(
        pageOf([{ ...baseItem, matchId: `m-${status}`, status }]),
      );
      renderPage();
      const cell = screen.getByTestId(`row-actions-empty-m-${status}`);
      expect(cell).toHaveAttribute("title", expected);
      // Action buttons must not render for non-actionable rows.
      expect(screen.queryByTestId(`approve-m-${status}`)).not.toBeInTheDocument();
      expect(screen.queryByTestId(`reject-m-${status}`)).not.toBeInTheDocument();
      expect(screen.queryByTestId(`defer-m-${status}`)).not.toBeInTheDocument();
    });
  });

  // RB-5: paginating to page 2 then approving the last row would leave the
  // reviewer staring at an empty page with only a Prev button. Effect detects
  // the dead-page state (page > 1, items.length === 0) and steps back.
  describe("auto-page-back on empty page (RB-5)", () => {
    it("steps back to page 1 when an optimistic removal empties page 2", () => {
      const buildWrap = () => (
        <MemoryRouter initialEntries={["/dashboard/review"]}>
          <LocationProbe />
          <ReviewQueuePage />
        </MemoryRouter>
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
});
