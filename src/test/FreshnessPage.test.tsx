import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { FreshnessItem } from "@/data/types";

// FreshnessPage smoke tests pinning the post-Option D shape:
//   • no in-page tab toggle (Undocumented moved to its own route)
//   • FreshnessTable renders with the data from useFreshnessPages
//   • SummaryBar gets the undocumented count for the deeplink pill
//   • Generate-from-table opens the GenerateDocModal
//   • Refresh button + tooltip + page heading still render
//
// Mocks are intentionally happy-path. Deeper sync-stage / optimistic
// state-machine coverage is pre-existing complexity untouched by the
// refactor — out of scope here.

const mockUseFreshnessPages = vi.fn();
const mockUseQueueSummary = vi.fn();
const mockUseUndocumentedServices = vi.fn();
const mockUseConfluenceLastSync = vi.fn();
const mockUseGitHubLastSync = vi.fn();
const mockUseWorkerHealth = vi.fn();
const mockUseDocGenerations = vi.fn();
const mockUseConfluenceSpaces = vi.fn();
const mockRefreshFreshnessMutate = vi.fn();
const mockCancelRefreshMutate = vi.fn();
const mockGenerateDocsMutateAsync = vi.fn();
const mockToast = vi.fn();
const mockInvalidateQueries = vi.fn();

vi.mock("@/hooks/useFreshness", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useFreshness")>(
    "@/hooks/useFreshness",
  );
  return {
    ...actual,
    // ATL-026 — `useFreshnessPages` now returns { items, total, hasMore }.
    // Existing test setups still pass `data: <array>` for clarity; this
    // shim adapts on read so individual tests don't have to change.
    useFreshnessPages: () => {
      const result = mockUseFreshnessPages();
      if (result && Array.isArray(result.data)) {
        return {
          ...result,
          data: {
            items: result.data,
            total: result.data.length,
            hasMore: false,
          },
        };
      }
      return result;
    },
    useUndocumentedServices: () => mockUseUndocumentedServices(),
    useRefreshFreshness: () => ({
      mutate: mockRefreshFreshnessMutate,
      isPending: false,
    }),
    useCancelRefresh: () => ({
      mutate: mockCancelRefreshMutate,
      isPending: false,
    }),
    useConfluenceLastSync: () => mockUseConfluenceLastSync(),
    // S1.2 — stubbed no-op (idle) by default. Tests asserting on the
    // GitHub stepper should override via mockUseGitHubLastSync.
    useGitHubLastSync: () => mockUseGitHubLastSync(),
    // S3.4 — worker version chip. Tests opt-in via mockUseWorkerHealth;
    // default below returns `worker: null` so the chip is absent.
    useWorkerHealth: () => mockUseWorkerHealth(),
    // P2.1 telemetry: pure no-op in tests so console.info doesn't
    // pollute test output and useMe() doesn't get probed without a
    // ClerkProvider.
    useImpactClassificationTelemetry: () => undefined,
  };
});

vi.mock("@/hooks/useMatchEvidence", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useMatchEvidence")>(
    "@/hooks/useMatchEvidence",
  );
  return {
    ...actual,
    useQueueSummary: () => mockUseQueueSummary(),
  };
});

vi.mock("@/hooks/useDocs", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useDocs")>("@/hooks/useDocs");
  return {
    ...actual,
    useDocGenerations: () => mockUseDocGenerations(),
    useConfluenceSpaces: () => mockUseConfluenceSpaces(),
    useGenerateDocs: () => ({
      mutate: vi.fn(),
      mutateAsync: mockGenerateDocsMutateAsync,
      isPending: false,
    }),
  };
});

vi.mock("@/lib/reviewState", async () => {
  const actual = await vi.importActual<typeof import("@/lib/reviewState")>("@/lib/reviewState");
  return { ...actual, useReviewState: () => ({ stored: {}, save: vi.fn() }) };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

// Win #32 — stub DetailPanel so we can drive `onApproveStarted` and
// `onClose` from the test without standing up the full ProposalsSection
// / ProposalRow / hook graph. Captures the item shape so we can assert
// the panel is rendered with the item the page selected.
vi.mock("@/components/dashboard/DetailPanel", () => ({
  default: ({
    item,
    onClose,
    onApproveStarted,
  }: {
    item: { id: string; status: string };
    onClose: () => void;
    onApproveStarted?: () => void;
  }) => (
    <div
      data-testid="detail-panel"
      data-item-id={item.id}
      data-item-status={item.status}
    >
      <button
        data-testid="detail-panel-fire-approve"
        onClick={() => onApproveStarted?.()}
      >
        fire-approve
      </button>
      <button data-testid="detail-panel-fire-close" onClick={onClose}>
        fire-close
      </button>
    </div>
  ),
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
    "@tanstack/react-query",
  );
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  };
});

import FreshnessPage from "../pages/FreshnessPage";

function makeItem(over: Partial<FreshnessItem> = {}): FreshnessItem {
  return {
    id: over.id ?? "fs-1",
    status: over.status ?? "yellow",
    pageTitle: over.pageTitle ?? "API Reference",
    space: over.space ?? "API",
    repo: over.repo ?? "acme/api-service",
    staleDays: over.staleDays ?? 12,
    lastCodeChange: over.lastCodeChange ?? "2026-04-15T00:00:00Z",
    lastDocUpdate: over.lastDocUpdate ?? "2026-04-03T00:00:00Z",
    confluenceUrl: over.confluenceUrl ?? "https://acme.atlassian.net/wiki/spaces/API/pages/123/Reference",
    commits: over.commits ?? [],
    serviceNodeId: over.serviceNodeId ?? "node-1",
    isAiGenerated: over.isAiGenerated,
    matchId: over.matchId ?? null,
    matchStatus: over.matchStatus ?? null,
  };
}

function renderPage() {
  return render(
    <TooltipProvider>
      <MemoryRouter>
        <FreshnessPage />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

describe("FreshnessPage (post-Option D)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseFreshnessPages.mockReturnValue({ data: [] });
    mockUseQueueSummary.mockReturnValue({ data: { tabs: { open: 0, trusted: 0, archive: 0 } } });
    mockUseUndocumentedServices.mockReturnValue({ data: [] });
    mockUseConfluenceLastSync.mockReturnValue({
      data: { syncStage: "idle", syncStartedAt: null, syncFinishedAt: null, syncError: null },
    });
    // S1.2 — default: GitHub idle (no active job). Tests that exercise
    // the stepper / dual-timestamp tooltip can override this per-case.
    mockUseGitHubLastSync.mockReturnValue({
      data: { connected: true, lastSyncedAt: null, activeJob: null },
    });
    // S5 — default: worker offline (`null`). Per-test overrides
    // set a heartbeat record to assert the chip behavior; offline
    // case asserts the new visible "Worker offline" pill.
    mockUseWorkerHealth.mockReturnValue({
      data: {
        api: { pid: 1, gitSha: "api1234", startedAt: new Date().toISOString() },
        worker: null,
      },
    });
    mockUseDocGenerations.mockReturnValue({ data: [] });
    mockUseConfluenceSpaces.mockReturnValue({ data: [], isLoading: false });
  });

  it("renders the page heading and a working Refresh button", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { level: 1, name: /^Freshness$/ }),
    ).toBeInTheDocument();
    const refreshBtn = screen.getByRole("button", { name: /Refresh/i });
    expect(refreshBtn).toBeInTheDocument();
    fireEvent.click(refreshBtn);
    expect(mockRefreshFreshnessMutate).toHaveBeenCalled();
  });

  // S1.2 — when a GitHub ingest is in flight, the stepper must render
  // the GitHub stage too. Confluence-only "isRefreshing" was the bug:
  // a click on Refresh now also enqueues INGEST_REPOS, so an active
  // GitHub job alone must keep the stepper visible.
  it("renders the GitHub stepper stage when a GitHub ingest is active", () => {
    mockUseGitHubLastSync.mockReturnValue({
      data: {
        connected: true,
        lastSyncedAt: null,
        activeJob: { progress: 42, startedAt: new Date().toISOString() },
      },
    });
    renderPage();
    const stepper = screen.getByTestId("refresh-stepper");
    expect(stepper).toBeInTheDocument();
    expect(stepper.textContent).toMatch(/GitHub 42%/);
  });

  // Win #21 — "Analyzing changes…" pill was removed; user explicitly asked.
  // Per-row drafter spinners (Win #19) + auto-refetch on sync done (Win #22)
  // cover the UX gap. `analyzing` boolean is still used to disable the
  // Refresh button during in-flight sync (regression guard below).
  describe("Win #21 — pill removed", () => {
    it("does NOT render the 'Analyzing changes…' pill regardless of analyzing state", () => {
      mockUseGitHubLastSync.mockReturnValue({
        data: { connected: true, lastSyncedAt: null, activeJob: null, analyzing: true },
      });
      renderPage();
      expect(screen.queryByTestId("analyzing-pill")).not.toBeInTheDocument();
    });

    it("still disables the Refresh button while analyzing=true (avoid double-sync)", () => {
      mockUseGitHubLastSync.mockReturnValue({
        data: { connected: true, lastSyncedAt: null, activeJob: null, analyzing: true },
      });
      renderPage();
      const refreshBtn = screen.getByRole("button", { name: /Refresh/i });
      expect(refreshBtn).toBeDisabled();
    });
  });

  // Sync-service status surface — user-facing pills.
  // Default (healthy) state renders nothing; we only break the
  // silence when refreshes are at risk. No backend identifiers
  // (gitSha / pid / heartbeat age / queue depth) leak into the
  // UI — operators have curl + .logs for that.
  describe("sync-service status pills", () => {
    function makeWorker(over: Partial<{
      gitSha: string;
      bootedAt: string;
      lastHeartbeatAt: string;
      lastJobCompletedAt: string | null;
      waitingCount: number;
    }> = {}) {
      const now = new Date().toISOString();
      return {
        pid: 2,
        gitSha: over.gitSha ?? "abc1234",
        bootedAt: over.bootedAt ?? now,
        lastHeartbeatAt: over.lastHeartbeatAt ?? now,
        lastJobCompletedAt: over.lastJobCompletedAt ?? null,
        waitingCount: over.waitingCount ?? 0,
      };
    }

    it("renders NOTHING when the system is healthy + api/worker match", () => {
      // Absence-of-error is the signal; the Refresh button + stepper
      // already convey "system is processing". A constant green chip
      // would be noise.
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "abc1234", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "abc1234" }),
        },
      });
      renderPage();
      expect(screen.queryByTestId("worker-version-chip")).not.toBeInTheDocument();
      expect(screen.queryByTestId("worker-offline-pill")).not.toBeInTheDocument();
    });

    it("renders a red 'Updates paused' pill when the sync service is unavailable (worker null)", () => {
      // beforeEach default has worker: null with a present api.
      renderPage();
      const pill = screen.getByTestId("worker-offline-pill");
      expect(pill).toBeInTheDocument();
      expect(pill.textContent).toMatch(/Updates paused/);
      // Backend identifiers must NOT leak into user-facing text.
      expect(pill.textContent).not.toMatch(/worker|gitSha|pid|heartbeat|redis/i);
    });

    it("renders an amber 'Updates may be delayed' pill on deploy skew (different api/worker shas)", () => {
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip).toBeInTheDocument();
      expect(chip.dataset.skew).toBe("true");
      expect(chip.textContent).toMatch(/Updates may be delayed/);
      // Skew shas must NOT appear in the user-facing chip text.
      expect(chip.textContent).not.toMatch(/oldbbb2|newaaa1/);
    });

    // Layer 3 — escalation. A skew that has lingered past
    // SKEW_ESCALATE_AFTER_MS (10 min) implies the auto-restart watchdog
    // did NOT recover. The pill changes color (amber → red) and copy
    // ("Updates may be delayed" → "Updates falling behind") so the
    // operator knows manual intervention is needed.
    it("stays AMBER when skew is recent (<10 min)", () => {
      const twoMinAgo = new Date(Date.now() - 2 * 60_000).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          skewSince: twoMinAgo,
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.dataset.skew).toBe("true");
      expect(chip.dataset.escalated).toBeUndefined();
      expect(chip.textContent).toMatch(/Updates may be delayed/);
      expect(chip.textContent).not.toMatch(/falling behind/i);
    });

    it("ESCALATES to red 'Updates falling behind' when skew has lasted past 10 minutes", () => {
      const fifteenMinAgo = new Date(Date.now() - 15 * 60_000).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          skewSince: fifteenMinAgo,
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.dataset.escalated).toBe("true");
      expect(chip.textContent).toMatch(/Updates falling behind/);
      // The amber copy must NOT appear in the escalated branch.
      expect(chip.textContent).not.toMatch(/Updates may be delayed/);
    });

    it("does NOT escalate when skewSince is missing from the API response (backward-compat)", () => {
      // An older API build (pre-L3) returns no skewSince field. The
      // dashboard must fall back to the amber pill — never accidentally
      // render the red escalated copy on missing data.
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          // no skewSince
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.dataset.escalated).toBeUndefined();
      expect(chip.textContent).toMatch(/Updates may be delayed/);
    });

    // Strict inequality boundary — Date.now() - skewSince > THRESHOLD.
    // We approach the threshold from each side with a small buffer to
    // avoid a race with test-execution lag (component's Date.now() runs
    // a few ms after the test sets up skewSince).
    it("stays amber just BELOW the threshold (~9m 30s of skew)", () => {
      const justUnder = new Date(Date.now() - (9 * 60_000 + 30_000)).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          skewSince: justUnder,
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.dataset.escalated).toBeUndefined();
      expect(chip.textContent).toMatch(/Updates may be delayed/);
    });

    it("DOES escalate at 10 minutes + 1 second (just past threshold)", () => {
      const justPastThreshold = new Date(Date.now() - (10 * 60_000 + 1_000)).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          skewSince: justPastThreshold,
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.dataset.escalated).toBe("true");
      expect(chip.textContent).toMatch(/Updates falling behind/);
    });

    // Precedence: worker-offline is a strictly worse failure than
    // skew (the chain is paused regardless of version). 🔴 "Updates
    // paused" must always win, never get covered by the skew pill.
    it("renders 🔴 'Updates paused' (NOT a skew pill) when worker is offline, even if skewSince is set", () => {
      const fifteenMinAgo = new Date(Date.now() - 15 * 60_000).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: null,
          skewSince: fifteenMinAgo, // would otherwise trigger escalation
        },
      });
      renderPage();
      // Offline pill wins — and is RED with "Updates paused" copy.
      const pill = screen.getByTestId("worker-offline-pill");
      expect(pill).toBeInTheDocument();
      expect(pill.textContent).toMatch(/Updates paused/);
      // Skew chip must NOT also render (no double-pill).
      expect(screen.queryByTestId("worker-version-chip")).not.toBeInTheDocument();
    });

    // Regression: tooltip copy must be human-readable, NOT leak SHAs
    // or other backend identifiers into user-facing text. This applies
    // to BOTH yellow and red escalated copy.
    it("escalated red pill copy must NOT leak gitSha / pid / heartbeat strings", () => {
      const fifteenMinAgo = new Date(Date.now() - 15 * 60_000).toISOString();
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ gitSha: "oldbbb2" }),
          skewSince: fifteenMinAgo,
        },
      });
      renderPage();
      const chip = screen.getByTestId("worker-version-chip");
      expect(chip.textContent).not.toMatch(/oldbbb2|newaaa1|gitSha|pid|heartbeat/i);
    });

    // ────────────────────────────────────────────────────────────
    // Multi-worker orphan pill (PR3 — covers the case where two
    // BullMQ workers are alive on different gitShas, round-robin'ing
    // jobs across stale + fresh code. Discoverability surface for the
    // boot guard's already-existing refusal mechanism.
    // ────────────────────────────────────────────────────────────

    it("renders the red 'Multiple workers detected' pill when workers[] has mixed gitShas", () => {
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "abc1234", startedAt: new Date().toISOString() },
          worker: makeWorker({ pid: 1000, gitSha: "abc1234" }),
          workers: [
            makeWorker({ pid: 1000, gitSha: "abc1234" }),
            makeWorker({ pid: 2000, gitSha: "stale99" }),
          ],
          multiWorker: true,
          workerShaSkew: true,
        },
      });
      renderPage();
      const pill = screen.getByTestId("multi-worker-pill");
      expect(pill).toBeInTheDocument();
      expect(pill.textContent).toMatch(/Multiple workers detected/);
    });

    it("does NOT render the multi-worker pill when workers[] is single OR all match", () => {
      // multiWorker=true but workerShaSkew=false (intentional scale-out,
      // all on same sha) → no pill. The pill is specifically for the
      // ORPHAN hazard (mixed shas), not for scale-out.
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "abc1234", startedAt: new Date().toISOString() },
          worker: makeWorker({ pid: 1000, gitSha: "abc1234" }),
          workers: [
            makeWorker({ pid: 1000, gitSha: "abc1234" }),
            makeWorker({ pid: 2000, gitSha: "abc1234" }),
          ],
          multiWorker: true,
          workerShaSkew: false,
        },
      });
      renderPage();
      expect(screen.queryByTestId("multi-worker-pill")).not.toBeInTheDocument();
      // Healthy state should also not show the skew chip.
      expect(screen.queryByTestId("worker-version-chip")).not.toBeInTheDocument();
    });

    it("multi-worker pill PRECEDES the api↔worker skew pill (orphan is the worse failure)", () => {
      // api on newaaa1, worker[0] on newaaa1 (matches api), worker[1]
      // on oldbbb2 (orphan). The legacy `worker:` field = workers[0]
      // matches api, so skew check would render nothing — but the
      // orphan IS the dominant signal here.
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ pid: 1000, gitSha: "newaaa1" }),
          workers: [
            makeWorker({ pid: 1000, gitSha: "newaaa1" }),
            makeWorker({ pid: 2000, gitSha: "oldbbb2" }),
          ],
          multiWorker: true,
          workerShaSkew: true,
        },
      });
      renderPage();
      expect(screen.getByTestId("multi-worker-pill")).toBeInTheDocument();
      expect(screen.queryByTestId("worker-version-chip")).not.toBeInTheDocument();
    });

    it("offline pill still wins over the multi-worker pill (offline is the worst failure)", () => {
      // Defensive: if the endpoint somehow reports worker:null while
      // also reporting multiWorker:true (shouldn't happen — but the
      // priority order must be unambiguous), offline takes precedence.
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "abc1234", startedAt: new Date().toISOString() },
          worker: null,
          workers: [],
          multiWorker: true, // inconsistent with worker:null but we test the priority
          workerShaSkew: true,
        },
      });
      renderPage();
      expect(screen.getByTestId("worker-offline-pill")).toBeInTheDocument();
      expect(screen.queryByTestId("multi-worker-pill")).not.toBeInTheDocument();
    });

    it("multi-worker pill copy does NOT leak the conflicting gitShas (just the pids for cleanup)", () => {
      mockUseWorkerHealth.mockReturnValue({
        data: {
          api: { pid: 1, gitSha: "newaaa1", startedAt: new Date().toISOString() },
          worker: makeWorker({ pid: 1000, gitSha: "newaaa1" }),
          workers: [
            makeWorker({ pid: 1000, gitSha: "newaaa1" }),
            makeWorker({ pid: 2000, gitSha: "stalebb" }),
          ],
          multiWorker: true,
          workerShaSkew: true,
        },
      });
      renderPage();
      const pill = screen.getByTestId("multi-worker-pill");
      // Pids in tooltip are operator-actionable (kill <pid>); gitShas
      // would only confuse the reader.
      expect(pill.textContent).not.toMatch(/newaaa1|stalebb|gitSha/i);
    });
  });

  it("does NOT render the old in-page tab toggle (regression guard for Option D)", () => {
    renderPage();
    // The old layout had two buttons: "Doc Freshness" and "Undocumented".
    // Both should be absent; navigation lives in the sidebar now.
    expect(
      screen.queryByRole("button", { name: /Doc Freshness/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Undocumented$/i }),
    ).not.toBeInTheDocument();
  });

  it("pipes useFreshnessPages data into the FreshnessTable (no UndocumentedTable on this page)", () => {
    mockUseFreshnessPages.mockReturnValue({
      data: [
        makeItem({ id: "a", pageTitle: "Page A" }),
        makeItem({ id: "b", pageTitle: "Page B" }),
      ],
    });
    renderPage();
    expect(screen.getByText("Page A")).toBeInTheDocument();
    expect(screen.getByText("Page B")).toBeInTheDocument();
    // UndocumentedTable's empty state would say "All services are documented" —
    // it must NOT render here.
    expect(
      screen.queryByText(/All services are documented/i),
    ).not.toBeInTheDocument();
  });

  it("SummaryBar surfaces the undocumented count as a Link to /dashboard/coverage-gaps", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [
        { id: "s-1", name: "billing", fullName: "acme/billing", language: "Go", serviceNodeId: "n-1" },
        { id: "s-2", name: "auth", fullName: "acme/auth", language: "TypeScript", serviceNodeId: "n-2" },
      ],
    });
    renderPage();
    const undocLink = screen.getByTestId("undocumented-link");
    expect(undocLink.getAttribute("href")).toBe("/dashboard/coverage-gaps");
    expect(undocLink.textContent).toMatch(/2\s*coverage gaps/i);
  });

  // Sprint item 2 — new-spaces pill: when a refresh discovers a Confluence
  // space whose pages have no trusted matches yet, the user shouldn't have
  // to guess where it went. The pill answers "you added a space, click here
  // to see it on Coverage gaps".
  it("renders the 'N new spaces' pill when undocumented services include structural-flavoured spaces", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [
        // A repo coverage gap — should NOT count toward newSpaceCount.
        { kind: "repo", id: "r-1", name: "billing", fullName: "acme/billing", language: "Go", serviceNodeId: "n-1" },
        // A space with pending triage — NOT structural, shouldn't count.
        {
          kind: "space",
          id: "sp-1",
          name: "Engineering",
          fullName: "ENG · Engineering",
          language: null,
          serviceNodeId: null,
          spaceKey: "ENG",
          siteUrl: "https://acme.atlassian.net",
          flavor: "triage_backlog",
          pendingMatchCount: 3,
        },
        // Two brand-new spaces with no matches yet — these are the ones
        // the pill counts.
        {
          kind: "space",
          id: "sp-2",
          name: "Platform",
          fullName: "PLAT · Platform",
          language: null,
          serviceNodeId: null,
          spaceKey: "PLAT",
          siteUrl: "https://acme.atlassian.net",
          flavor: "structural",
          pendingMatchCount: 0,
        },
        {
          kind: "space",
          id: "sp-3",
          name: "Design",
          fullName: "DSGN · Design",
          language: null,
          serviceNodeId: null,
          spaceKey: "DSGN",
          siteUrl: "https://acme.atlassian.net",
          flavor: "structural",
          pendingMatchCount: 0,
        },
      ],
    });
    renderPage();
    const newSpacesLink = screen.getByTestId("new-spaces-link");
    expect(newSpacesLink.getAttribute("href")).toBe("/dashboard/coverage-gaps?flavor=structural");
    expect(newSpacesLink.textContent).toMatch(/2\s*new spaces/i);
  });

  it("does NOT render the 'new spaces' pill when there are no structural-flavoured space gaps", () => {
    mockUseUndocumentedServices.mockReturnValue({
      data: [
        { kind: "repo", id: "r-1", name: "billing", fullName: "acme/billing", language: "Go", serviceNodeId: "n-1" },
      ],
    });
    renderPage();
    expect(screen.queryByTestId("new-spaces-link")).not.toBeInTheDocument();
  });

  it("clicking a status filter pill on SummaryBar narrows FreshnessTable to that status", () => {
    mockUseFreshnessPages.mockReturnValue({
      data: [
        makeItem({ id: "a", pageTitle: "Stale page", status: "red" }),
        makeItem({ id: "b", pageTitle: "Fresh page", status: "green" }),
      ],
    });
    renderPage();
    // Both rows visible by default.
    expect(screen.getByText("Stale page")).toBeInTheDocument();
    expect(screen.getByText("Fresh page")).toBeInTheDocument();

    // The "Stale" pill (key="red") on SummaryBar becomes a status filter.
    const stalePill = screen.getByRole("button", { name: /Stale/i });
    fireEvent.click(stalePill);

    // Now only the red row remains.
    expect(screen.getByText("Stale page")).toBeInTheDocument();
    expect(screen.queryByText("Fresh page")).not.toBeInTheDocument();
  });

  it("clicking the same status filter twice clears the filter (toggle behaviour)", () => {
    mockUseFreshnessPages.mockReturnValue({
      data: [
        makeItem({ id: "a", pageTitle: "Stale page", status: "red" }),
        makeItem({ id: "b", pageTitle: "Fresh page", status: "green" }),
      ],
    });
    renderPage();
    const stalePill = screen.getByRole("button", { name: /Stale/i });
    fireEvent.click(stalePill);
    expect(screen.queryByText("Fresh page")).not.toBeInTheDocument();
    fireEvent.click(stalePill);
    // Both rows back.
    expect(screen.getByText("Stale page")).toBeInTheDocument();
    expect(screen.getByText("Fresh page")).toBeInTheDocument();
  });

  it("Generate-doc button on a no_doc row opens the GenerateDocModal", () => {
    mockUseFreshnessPages.mockReturnValue({
      data: [makeItem({ id: "nd", pageTitle: "Undoc service", status: "no_doc" })],
    });
    mockUseConfluenceSpaces.mockReturnValue({
      data: [{ id: "spc-1", key: "API", name: "API space" }],
      isLoading: false,
    });
    renderPage();
    const generateBtn = screen.getByRole("button", { name: /Generate doc/i });
    fireEvent.click(generateBtn);
    expect(
      screen.getByRole("heading", { level: 2, name: /Generate documentation/i }),
    ).toBeInTheDocument();
    // Modal subtitle scopes to the row's title.
    const modalHeading = screen.getByRole("heading", { level: 2 });
    expect(modalHeading.closest("div")?.textContent).toContain("Undoc service");
  });

  // P0 (2026-05-14): silent-drop visibility — when the API reports a
  // syncDroppedAt (set by the worker's onDropped callback after retries
  // exhaust), the page must surface a destructive banner with a Retry CTA.
  describe("Refresh dropped banner", () => {
    it("renders a destructive banner when syncDroppedAt is set and not refreshing", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "dropped",
          syncStartedAt: null,
          syncFinishedAt: null,
          syncError: null,
          syncDroppedAt: "2026-05-14T10:08:33.633Z",
          syncDroppedReason: "Lock busy after 13 retries (scope=doc-pipeline)",
        },
      });
      renderPage();
      const banner = screen.getByTestId("refresh-dropped-banner");
      expect(banner).toBeInTheDocument();
      expect(banner.textContent).toMatch(/Last refresh dropped/i);
      expect(banner.textContent).toMatch(/Lock busy after 13 retries/);
      // Retry button is in the banner.
      expect(
        screen.getByRole("button", { name: /^Retry$/i }),
      ).toBeInTheDocument();
    });

    it("does NOT render the banner when syncDroppedAt is null", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "idle",
          syncStartedAt: null,
          syncFinishedAt: "2026-05-14T09:00:00Z",
          syncError: null,
          syncDroppedAt: null,
          syncDroppedReason: null,
        },
      });
      renderPage();
      expect(
        screen.queryByTestId("refresh-dropped-banner"),
      ).not.toBeInTheDocument();
    });

    it("hides the banner while a refresh is actively running", () => {
      // syncDroppedAt is set, but syncStage is "ingesting" — a retry is in
      // flight. Flashing a stale drop banner during the retry would be
      // confusing; banner must wait for the new run to land.
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncDroppedAt: "2026-05-14T10:08:33.633Z",
          syncDroppedReason: "Lock busy after 13 retries (scope=doc-pipeline)",
        },
      });
      renderPage();
      expect(
        screen.queryByTestId("refresh-dropped-banner"),
      ).not.toBeInTheDocument();
    });

    it("clicking Retry calls the refresh mutation", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "dropped",
          syncStartedAt: null,
          syncFinishedAt: null,
          syncError: null,
          syncDroppedAt: "2026-05-14T10:08:33.633Z",
          syncDroppedReason: "Lock busy after 13 retries (scope=doc-pipeline)",
        },
      });
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));
      expect(mockRefreshFreshnessMutate).toHaveBeenCalled();
    });

    it("falls back to a generic reason when syncDroppedReason is null", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "dropped",
          syncStartedAt: null,
          syncFinishedAt: null,
          syncError: null,
          syncDroppedAt: "2026-05-14T10:08:33.633Z",
          syncDroppedReason: null,
        },
      });
      renderPage();
      const banner = screen.getByTestId("refresh-dropped-banner");
      expect(banner.textContent).toMatch(/Lock held by another job/);
    });
  });

  // P1 progress + cancel (2026-05-14): stepper shows page counts during
  // ingest; Cancel button is visible only during refresh and flips to
  // "Cancelling…" once the user clicks it.
  describe("Per-stage progress + Cancel", () => {
    it("renders Confluence stage with N/M page counts during ingest", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncPageTotal: 26,
          syncPageProcessed: 14,
        },
      });
      renderPage();
      const stepper = screen.getByTestId("refresh-stepper");
      expect(stepper.textContent).toMatch(/Confluence 14\/26/);
    });

    it("renders Confluence stage WITHOUT counts when total is null (legacy/cold start)", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncPageTotal: null,
          syncPageProcessed: null,
        },
      });
      renderPage();
      const stepper = screen.getByTestId("refresh-stepper");
      // No "X/Y" pattern in the chip; just the bare label.
      expect(stepper.textContent).not.toMatch(/Confluence \d+\/\d+/);
      expect(stepper.textContent).toMatch(/Confluence/);
    });

    it("renders a Cancel button while a refresh is in flight", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncCancelRequestedAt: null,
        },
      });
      renderPage();
      expect(screen.getByTestId("refresh-cancel")).toBeInTheDocument();
    });

    it("does NOT render the Cancel button when no refresh is in flight", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "idle",
          syncStartedAt: null,
          syncFinishedAt: "2026-05-14T09:00:00Z",
          syncError: null,
        },
      });
      renderPage();
      expect(screen.queryByTestId("refresh-cancel")).not.toBeInTheDocument();
    });

    it("replaces Cancel with 'Cancelling…' when syncCancelRequestedAt is set mid-refresh", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncCancelRequestedAt: "2026-05-14T10:30:00Z",
        },
      });
      renderPage();
      expect(screen.queryByTestId("refresh-cancel")).not.toBeInTheDocument();
      expect(screen.getByTestId("refresh-cancelling")).toBeInTheDocument();
    });

    it("clicking Cancel fires useCancelRefresh.mutate", () => {
      mockUseConfluenceLastSync.mockReturnValue({
        data: {
          syncStage: "ingesting",
          syncStartedAt: new Date().toISOString(),
          syncFinishedAt: null,
          syncError: null,
          syncCancelRequestedAt: null,
        },
      });
      renderPage();
      fireEvent.click(screen.getByTestId("refresh-cancel"));
      expect(mockCancelRefreshMutate).toHaveBeenCalled();
    });
  });

  // Win #32 — defer the post-Approve panel close until the doc's chip
  // actually flips to fresh. Without this defer, the panel disappears
  // ~3-10s before the table chip turns green, producing a visible jump.
  describe("Win #32 — defer sidebar close until doc flips to fresh", () => {
    it("clicking Approve does NOT close the panel while the item is still drifting", () => {
      const yellow = makeItem({ id: "win32-a", status: "yellow" });
      mockUseFreshnessPages.mockReturnValue({ data: [yellow] });
      renderPage();
      fireEvent.click(screen.getByText(yellow.pageTitle));
      // Panel opened on the yellow item.
      expect(screen.getByTestId("detail-panel")).toHaveAttribute(
        "data-item-status",
        "yellow",
      );
      // Approve was clicked inside the panel.
      fireEvent.click(screen.getByTestId("detail-panel-fire-approve"));
      // Critical assertion: panel still rendered. No premature close.
      expect(screen.getByTestId("detail-panel")).toBeInTheDocument();
    });

    it("auto-closes the panel ~700ms AFTER the pending item flips to status=green", () => {
      vi.useFakeTimers();
      try {
        const yellow = makeItem({ id: "win32-b", status: "yellow" });
        mockUseFreshnessPages.mockReturnValue({ data: [yellow] });
        const { rerender } = renderPage();
        fireEvent.click(screen.getByText(yellow.pageTitle));
        fireEvent.click(screen.getByTestId("detail-panel-fire-approve"));
        expect(screen.getByTestId("detail-panel")).toBeInTheDocument();
        // Worker writeback + COMPUTE_FRESHNESS runs; freshness refetch
        // returns the same id with the chip flipped to green.
        mockUseFreshnessPages.mockReturnValue({
          data: [{ ...yellow, status: "green" as const }],
        });
        rerender(
          <TooltipProvider>
            <MemoryRouter>
              <FreshnessPage />
            </MemoryRouter>
          </TooltipProvider>,
        );
        // Panel must still be open immediately after the chip turns
        // green — the watcher delays close so the user visibly sees
        // the chip transition first.
        expect(screen.getByTestId("detail-panel")).toBeInTheDocument();
        // After the 700ms delay → panel auto-closes.
        act(() => {
          vi.advanceTimersByTime(800);
        });
        expect(screen.queryByTestId("detail-panel")).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does NOT auto-close when a DIFFERENT item flips to green", () => {
      vi.useFakeTimers();
      try {
        const yellowA = makeItem({ id: "win32-c-A", status: "yellow", pageTitle: "Page A" });
        const yellowB = makeItem({ id: "win32-c-B", status: "yellow", pageTitle: "Page B" });
        mockUseFreshnessPages.mockReturnValue({ data: [yellowA, yellowB] });
        const { rerender } = renderPage();
        fireEvent.click(screen.getByText("Page A"));
        fireEvent.click(screen.getByTestId("detail-panel-fire-approve"));
        // Page B flips green; the panel is open on Page A.
        mockUseFreshnessPages.mockReturnValue({
          data: [yellowA, { ...yellowB, status: "green" as const }],
        });
        rerender(
          <TooltipProvider>
            <MemoryRouter>
              <FreshnessPage />
            </MemoryRouter>
          </TooltipProvider>,
        );
        // Even after the 700ms watcher delay would have fired, the panel
        // must stay open — only the PENDING item's transition closes it.
        act(() => {
          vi.advanceTimersByTime(800);
        });
        expect(screen.getByTestId("detail-panel")).toHaveAttribute(
          "data-item-id",
          "win32-c-A",
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("manual close (X / Esc) closes immediately and clears the pending flag", () => {
      const yellow = makeItem({ id: "win32-d", status: "yellow" });
      mockUseFreshnessPages.mockReturnValue({ data: [yellow] });
      renderPage();
      fireEvent.click(screen.getByText(yellow.pageTitle));
      fireEvent.click(screen.getByTestId("detail-panel-fire-approve"));
      fireEvent.click(screen.getByTestId("detail-panel-fire-close"));
      expect(screen.queryByTestId("detail-panel")).not.toBeInTheDocument();
    });
  });

  // S2.review-fix — MyQueuePage's "Open" button deeplinks here with
  // `?matchId=...`. FreshnessPage must find the row whose matchId
  // equals the param and open its DetailPanel; otherwise the deeplink
  // is a dead pointer.
  describe("matchId deeplink from MyQueuePage", () => {
    it("opens the DetailPanel for the row whose matchId matches the URL param", () => {
      const item = makeItem({ id: "fs-target", matchId: "match-42", pageTitle: "Target row" });
      const other = makeItem({ id: "fs-other", matchId: "match-99", pageTitle: "Other row" });
      mockUseFreshnessPages.mockReturnValue({ data: [item, other] });
      render(
        <TooltipProvider>
          <MemoryRouter initialEntries={["/dashboard?matchId=match-42"]}>
            <FreshnessPage />
          </MemoryRouter>
        </TooltipProvider>,
      );
      const panel = screen.getByTestId("detail-panel");
      expect(panel.getAttribute("data-item-id")).toBe("fs-target");
    });

    it("toasts when no row in the loaded data carries the requested matchId", () => {
      mockUseFreshnessPages.mockReturnValue({
        data: [makeItem({ id: "fs-1", matchId: "match-different" })],
      });
      render(
        <TooltipProvider>
          <MemoryRouter initialEntries={["/dashboard?matchId=match-missing"]}>
            <FreshnessPage />
          </MemoryRouter>
        </TooltipProvider>,
      );
      // No panel should be auto-opened.
      expect(screen.queryByTestId("detail-panel")).not.toBeInTheDocument();
      // Toast surfaces a graceful "we couldn't find it" message.
      expect(mockToast).toHaveBeenCalledTimes(1);
      const toastArgs = mockToast.mock.calls[0]![0] as { title: string };
      expect(toastArgs.title).toMatch(/couldn't open/i);
    });

    it("does NOT toast or open anything when the URL has no matchId param (no-op on normal nav)", () => {
      mockUseFreshnessPages.mockReturnValue({
        data: [makeItem({ id: "fs-1", matchId: "match-1" })],
      });
      renderPage();
      expect(screen.queryByTestId("detail-panel")).not.toBeInTheDocument();
      expect(mockToast).not.toHaveBeenCalled();
    });
  });
});
