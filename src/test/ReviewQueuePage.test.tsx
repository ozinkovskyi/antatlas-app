import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// Mock the match hooks so the page renders without a QueryClient or Auth provider.
const mockUseReviewQueue = vi.fn();
const mockApproveMutate = vi.fn();
const mockRejectMutate = vi.fn();
const mockDeferMutate = vi.fn();

vi.mock("../hooks/useMatchEvidence", () => ({
  useReviewQueue: (opts: unknown) => mockUseReviewQueue(opts),
  useApproveMatch: () => ({ mutate: mockApproveMutate, isPending: false }),
  useRejectMatch: () => ({ mutate: mockRejectMutate, isPending: false }),
  useDeferMatch: () => ({ mutate: mockDeferMutate, isPending: false }),
}));

const mockToast = vi.fn();
vi.mock("../hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import ReviewQueuePage from "../pages/ReviewQueuePage";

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

describe("ReviewQueuePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requests needs_review by default and renders a queue row with target + top signal", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    render(<ReviewQueuePage />);

    expect(mockUseReviewQueue).toHaveBeenCalledWith(
      expect.objectContaining({ status: "needs_review", page: 1 }),
    );
    expect(screen.getByText("Payments API Reference")).toBeInTheDocument();
    expect(screen.getByText("acme/api")).toBeInTheDocument();
    expect(screen.getByText("GitHub URL")).toBeInTheDocument();
    // signalCount=3 → "+2" past the displayed top signal
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  it("approve button on a queue row dispatches useApproveMatch with the match id", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    render(<ReviewQueuePage />);
    fireEvent.click(screen.getByTestId("approve-match-1"));

    expect(mockApproveMutate).toHaveBeenCalledWith(
      { matchId: "match-1" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("reject prompts for a reason and skips the call when canceled (backend requires reason)", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValue(null);

    render(<ReviewQueuePage />);
    fireEvent.click(screen.getByTestId("reject-match-1"));

    expect(promptSpy).toHaveBeenCalled();
    expect(mockRejectMutate).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it("reject with a reason calls useRejectMatch", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValue("wrong repo");

    render(<ReviewQueuePage />);
    fireEvent.click(screen.getByTestId("reject-match-1"));

    expect(mockRejectMutate).toHaveBeenCalledWith(
      { matchId: "match-1", reason: "wrong repo" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    promptSpy.mockRestore();
  });

  it("defer dispatches useDeferMatch", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([baseItem]));

    render(<ReviewQueuePage />);
    fireEvent.click(screen.getByTestId("defer-match-1"));

    expect(mockDeferMutate).toHaveBeenCalledWith(
      { matchId: "match-1" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("switching tab refetches the chosen status and resets page to 1", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([]));

    render(<ReviewQueuePage />);
    fireEvent.click(screen.getByText("Confirmed"));

    expect(mockUseReviewQueue).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "confirmed", page: 1 }),
    );
  });

  it("renders an empty state when the queue is clear", () => {
    mockUseReviewQueue.mockReturnValue(pageOf([]));

    render(<ReviewQueuePage />);

    expect(screen.getByText(/No matches with status/)).toBeInTheDocument();
  });

  it("renders a loading spinner while fetching", () => {
    mockUseReviewQueue.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    });

    render(<ReviewQueuePage />);

    expect(screen.getByText(/Loading queue/)).toBeInTheDocument();
  });

  it("surfaces a fetch error in-line", () => {
    mockUseReviewQueue.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { message: "boom" },
    });

    render(<ReviewQueuePage />);

    expect(screen.getByText(/Failed to load queue/)).toBeInTheDocument();
    expect(screen.getByText(/boom/)).toBeInTheDocument();
  });

  it("hasMore=true keeps Next enabled; hasMore=false disables it", () => {
    mockUseReviewQueue.mockReturnValueOnce(pageOf([baseItem], { total: 100, hasMore: true }));
    const { rerender } = render(<ReviewQueuePage />);
    const nextActive = screen.getByText("Next").closest("button")!;
    expect(nextActive).not.toBeDisabled();

    mockUseReviewQueue.mockReturnValueOnce(pageOf([baseItem], { total: 1, hasMore: false }));
    rerender(<ReviewQueuePage />);
    const nextLast = screen.getByText("Next").closest("button")!;
    expect(nextLast).toBeDisabled();
  });
});
