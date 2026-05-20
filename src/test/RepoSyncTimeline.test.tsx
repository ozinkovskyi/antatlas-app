import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

const { useRepoSyncRunsMock } = vi.hoisted(() => ({
  useRepoSyncRunsMock: vi.fn(),
}));

vi.mock("@/hooks/useRepos", async (importActual) => {
  const actual = await importActual<typeof import("@/hooks/useRepos")>();
  return { ...actual, useRepoSyncRuns: useRepoSyncRunsMock };
});

import { RepoSyncTimeline } from "@/components/dashboard/RepoSyncTimeline";

beforeEach(() => vi.clearAllMocks());

function renderTimeline() {
  return render(
    <TooltipProvider>
      <RepoSyncTimeline repoId="repo-1" />
    </TooltipProvider>,
  );
}

describe("RepoSyncTimeline", () => {
  it("shows the loading state while sync runs are being fetched", () => {
    useRepoSyncRunsMock.mockReturnValue({ data: undefined, isLoading: true, error: null });
    renderTimeline();
    expect(screen.getByTestId("sync-timeline-loading")).toBeInTheDocument();
  });

  it("shows the error state when the fetch fails", () => {
    useRepoSyncRunsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error("nope"),
    });
    renderTimeline();
    expect(screen.getByTestId("sync-timeline-error")).toBeInTheDocument();
  });

  it("shows the empty state when no sync has run yet", () => {
    useRepoSyncRunsMock.mockReturnValue({ data: { runs: [] }, isLoading: false, error: null });
    renderTimeline();
    expect(screen.getByTestId("sync-timeline-empty")).toBeInTheDocument();
  });

  it("renders a row per sync run with skip-reason chips when present", () => {
    useRepoSyncRunsMock.mockReturnValue({
      data: {
        runs: [
          {
            id: "sj-2",
            scope: "repo",
            status: "done",
            startedAt: "2026-05-10T00:00:00Z",
            completedAt: "2026-05-10T00:01:00Z",
            skipReasons: { NO_TRUSTED_MATCH: 2, NO_RELEVANT_EVENTS: 1 },
          },
          {
            id: "sj-1",
            scope: "repo",
            status: "failed",
            startedAt: "2026-05-09T00:00:00Z",
            completedAt: null,
            skipReasons: {},
          },
        ],
      },
      isLoading: false,
      error: null,
    });
    renderTimeline();
    expect(screen.getByTestId("sync-run-sj-2")).toBeInTheDocument();
    expect(screen.getByTestId("sync-run-sj-1")).toBeInTheDocument();
    // Friendly short labels for skip chips — these are user-facing strings.
    expect(screen.getByTestId("sync-skip-sj-2-NO_TRUSTED_MATCH")).toHaveTextContent(/no trusted match/i);
    expect(screen.getByTestId("sync-skip-sj-2-NO_RELEVANT_EVENTS")).toHaveTextContent(/no relevant events/i);
    // The empty-skipReasons row should not render any chips.
    expect(screen.queryByTestId(/^sync-skip-sj-1-/)).not.toBeInTheDocument();
  });

  it("renders 'in flight' duration when completedAt is null", () => {
    useRepoSyncRunsMock.mockReturnValue({
      data: {
        runs: [
          {
            id: "sj-inflight",
            scope: "repo",
            status: "active",
            startedAt: new Date().toISOString(),
            completedAt: null,
            skipReasons: {},
          },
        ],
      },
      isLoading: false,
      error: null,
    });
    renderTimeline();
    expect(screen.getByText(/in flight/i)).toBeInTheDocument();
  });
});
