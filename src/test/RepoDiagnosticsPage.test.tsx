import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// Hook is mocked so each render test controls exactly one scenario.
// Mocked at the module level via vi.hoisted because the page imports the
// hook by name at top of file.
const { useRepoDiagnosticsMock, useRepoSyncRunsMock } = vi.hoisted(() => ({
  useRepoDiagnosticsMock: vi.fn(),
  useRepoSyncRunsMock: vi.fn(),
}));

vi.mock("@/hooks/useRepos", async (importActual) => {
  const actual = await importActual<typeof import("@/hooks/useRepos")>();
  return {
    ...actual,
    useRepoDiagnostics: useRepoDiagnosticsMock,
    useRepoSyncRuns: useRepoSyncRunsMock,
  };
});

// Default useRepoSyncRuns to empty so RepoSyncTimeline (rendered inside
// the page) doesn't interfere with the diagnostic-headline assertions.
beforeEach(() => {
  vi.clearAllMocks();
  useRepoSyncRunsMock.mockReturnValue({ data: { runs: [] }, isLoading: false, error: null });
});

import RepoDiagnosticsPage from "@/pages/RepoDiagnosticsPage";

function renderAt(id = "repo-1") {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/dashboard/repos/${id}`]}>
        <Routes>
          <Route path="/dashboard/repos/:id" element={<RepoDiagnosticsPage />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
}

const emptyMatches = {
  auto_linked: 0,
  confirmed: 0,
  needs_review: 0,
  rejected: 0,
  deferred: 0,
  unmapped: 0,
};

const emptySkipReasons = {
  NO_DOC_SOURCE: 0,
  NO_TRUSTED_MATCH: 0,
  MATCH_UNTRUSTED_MID_COMPUTE: 0,
  NO_RELEVANT_EVENTS: 0,
  NO_TRANSITION: 0,
  DEDUP_OPEN_PROPOSAL: 0,
};

describe("RepoDiagnosticsPage", () => {
  it("renders the loading state while the diagnostic query is in flight", () => {
    useRepoDiagnosticsMock.mockReturnValue({ data: undefined, isLoading: true, error: null });
    renderAt();
    expect(screen.getByText(/Loading diagnostics/i)).toBeInTheDocument();
  });

  it("renders the error card when the diagnostic query fails", () => {
    useRepoDiagnosticsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error("Repository not found"),
    });
    renderAt();
    expect(screen.getByText(/Couldn't load diagnostics/i)).toBeInTheDocument();
    expect(screen.getByText(/Repository not found/i)).toBeInTheDocument();
  });

  it("flags the needs_review backlog as the headline and deep-links to the review queue", () => {
    useRepoDiagnosticsMock.mockReturnValue({
      data: {
        repo: { id: "repo-1", name: "cc_api", fullName: "ozinkovskyi/cc_api", lastSyncedAt: null },
        matches: { ...emptyMatches, needs_review: 3 },
        pagesLinked: 5,
        pagesWithoutDocSource: 0,
        lastSyncSkipReasons: emptySkipReasons,
        lastSync: null,
      },
      isLoading: false,
      error: null,
    });
    renderAt();
    expect(screen.getByText(/0 trusted matches/i)).toBeInTheDocument();
    expect(screen.getByText(/3 matches are stuck in needs_review/i)).toBeInTheDocument();
    const cta = screen.getByRole("link", { name: /Open review queue/i });
    expect(cta).toHaveAttribute("href", "/dashboard/review?repoId=repo-1");
  });

  it("explains 'no doc-code references at all' when no matches AND no linked pages exist", () => {
    useRepoDiagnosticsMock.mockReturnValue({
      data: {
        repo: { id: "repo-1", name: "lone_repo", fullName: "org/lone_repo", lastSyncedAt: null },
        matches: emptyMatches,
        pagesLinked: 0,
        pagesWithoutDocSource: 0,
        lastSyncSkipReasons: emptySkipReasons,
        lastSync: null,
      },
      isLoading: false,
      error: null,
    });
    renderAt();
    expect(screen.getByText(/no doc-code references at all/i)).toBeInTheDocument();
    // No CTA here — there's nothing to approve.
    expect(screen.queryByRole("link", { name: /Open review queue/i })).not.toBeInTheDocument();
  });

  it("renders skip-reason chips with their friendly labels when last sync produced skips", () => {
    useRepoDiagnosticsMock.mockReturnValue({
      data: {
        repo: { id: "repo-1", name: "cc_api", fullName: "ozinkovskyi/cc_api", lastSyncedAt: null },
        matches: { ...emptyMatches, auto_linked: 4 },
        pagesLinked: 4,
        pagesWithoutDocSource: 1,
        lastSyncSkipReasons: { ...emptySkipReasons, NO_TRUSTED_MATCH: 7, NO_TRANSITION: 2 },
        lastSync: {
          id: "sj-1",
          startedAt: "2026-05-15T00:00:00Z",
          completedAt: "2026-05-15T00:01:00Z",
          status: "done",
        },
      },
      isLoading: false,
      error: null,
    });
    renderAt();
    // Friendly-label assertions — these are user-facing strings; copy
    // regressions should fail loudly.
    expect(screen.getByText(/no trusted match for page/i)).toBeInTheDocument();
    expect(screen.getByText(/freshness state unchanged/i)).toBeInTheDocument();
  });
});
