import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Targeted test for the "Done on GitHub? Sync now" button on SettingsPage.
// Covers the handleSyncRepos toast logic added in aad738b.
// Renders the full SettingsPage with every hook mocked at module level.

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => mockApi,
}));

const mockInvalidateQueries = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-query", async (importOriginal) => {
  const real = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...real,
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  };
});

vi.mock("@/hooks/useDensity", () => ({
  useDensity: () => ({ density: "default", setDensity: vi.fn() }),
}));

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    data: {
      github: { connected: true, accountLogin: "acme", installationId: 123 },
      confluence: { connected: false },
      slack: { connected: false },
      champions: [],
    },
  }),
}));

vi.mock("@/hooks/useTeamMembers", () => ({ useTeamMembers: () => ({ data: { members: [], memberCap: 10, membersActive: 0, pendingRejections: [] }, isLoading: false, isError: false }), useUpdateMemberRole: () => ({ mutate: vi.fn(), isPending: false }), useRemoveMember: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/useAuditLog", () => ({ useAuditEvents: () => ({ data: { items: [], total: 0, page: 1, pageSize: 20 }, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({ data: { userId: "u-1", org: { id: "org-1", name: "Acme", clerkOrgId: null }, membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" }, connections: { github: { connected: true }, confluence: { connected: false } } } }),
}));

vi.mock("@/hooks/useRepos", () => ({
  useRepos: () => ({ data: [{ id: "repo-1", fullName: "acme/api", language: "ts", fileCount: 100, lastSyncedAt: null }] }),
  useDeleteRepo: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// The useSyncStatus mock state is dynamic so individual tests can drive
// the sync_job lifecycle (active → done) and assert on the completion
// useEffect's invalidations.
const mockSyncJobs = vi.hoisted(() => ({ value: [] as Array<{ id: string; scope: string; status: string; error: string | null }> }));
vi.mock("@/hooks/useSyncStatus", () => ({
  useSyncStatus: () => ({
    data: mockSyncJobs.value,
    hasActiveOrgSync: mockSyncJobs.value.some((j) => j.scope === "org" && j.status === "active"),
    getRepoSync: () => null,
  }),
}));

// Heavy panels — render minimal stubs so the page mounts without their
// hook surfaces.
vi.mock("@/components/settings/FreshnessTuningPanel", () => ({
  FreshnessTuningPanel: () => null,
}));
vi.mock("@/components/settings/RetentionPanel", () => ({
  RetentionPanel: () => null,
}));
vi.mock("@/components/settings/DrafterBudgetPanel", () => ({
  DrafterBudgetPanel: () => null,
}));
vi.mock("@/components/settings/UsagePanel", () => ({
  UsagePanel: () => <div data-testid="usage-panel-stub" />,
}));
vi.mock("@/components/settings/UsageHistoryPanel", () => ({
  UsageHistoryPanel: () => <div data-testid="usage-history-stub" />,
}));

import SettingsPage from "../pages/SettingsPage";
import { TooltipProvider } from "../components/ui/tooltip";

function renderSettings() {
  return render(
    <TooltipProvider>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

describe("SettingsPage handleSyncRepos — toast branches (aad738b)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSyncJobs.value = [];
    // The "Done on GitHub? Sync now" button only appears after the user
    // clicks "Manage access on GitHub" — which fires api.get on
    // /api/v1/github/manage-url. Resolve that with a no-op URL.
    mockApi.get.mockResolvedValue({ url: "https://github.com/apps/acme" });
  });

  async function clickManageAccess() {
    fireEvent.click(screen.getByRole("button", { name: /manage access on github/i }));
    // Wait for showSyncHint to flip → "Done on GitHub? Sync now" visible.
    await waitFor(() => screen.getByRole("button", { name: /done on github/i }));
  }

  it("queued:true with newRepoCount=1 → toast 'Syncing 1 new repo' (singular)", async () => {
    mockApi.post.mockResolvedValue({ queued: true, newRepoCount: 1 });
    renderSettings();
    await clickManageAccess();
    fireEvent.click(screen.getByRole("button", { name: /done on github/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({ title: "Syncing 1 new repo" });
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["sync-status"] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["repos"] });
  });

  it("queued:true with newRepoCount=5 → toast 'Syncing 5 new repos' (plural)", async () => {
    mockApi.post.mockResolvedValue({ queued: true, newRepoCount: 5 });
    renderSettings();
    await clickManageAccess();
    fireEvent.click(screen.getByRole("button", { name: /done on github/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({ title: "Syncing 5 new repos" });
    });
  });

  it("queued:false → toast 'No new repos to sync', no sync-status invalidation", async () => {
    mockApi.post.mockResolvedValue({ queued: false, newRepoCount: 0 });
    renderSettings();
    await clickManageAccess();
    fireEvent.click(screen.getByRole("button", { name: /done on github/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({ title: "No new repos to sync" });
    });
    // sync-status should NOT be invalidated (nothing to poll).
    const syncStatusCalls = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "sync-status",
    );
    expect(syncStatusCalls).toHaveLength(0);
    // repos invalidated regardless — deleteMany cleanup may have happened.
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["repos"] });
  });

  it("409 response → 'Sync already in progress' toast, no other toast fires", async () => {
    const error: Error & { status?: number } = new Error("conflict");
    error.status = 409;
    mockApi.post.mockRejectedValue(error);
    renderSettings();
    await clickManageAccess();
    fireEvent.click(screen.getByRole("button", { name: /done on github/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({ title: "Sync already in progress" });
    });
    // Ensure the success-path toasts didn't ALSO fire.
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/Syncing/) }));
    expect(mockToast).not.toHaveBeenCalledWith({ title: "No new repos to sync" });
  });

  it("repos query invalidated even when queued:false (cleanup-only sweep)", async () => {
    mockApi.post.mockResolvedValue({ queued: false, newRepoCount: 0 });
    renderSettings();
    await clickManageAccess();
    fireEvent.click(screen.getByRole("button", { name: /done on github/i }));

    await waitFor(() => {
      expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["repos"] });
    });
  });
});

// ─── Post-sync invalidation (the user's "match new repo against existing
//     Confluence docs" expectation) ──────────────────────────────────

describe("SettingsPage — sync_job completion invalidates freshness + queue surfaces", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSyncJobs.value = [];
    mockApi.get.mockResolvedValue({ url: "https://github.com/apps/acme" });
  });

  it("transitions from active → done: invalidates freshness AND matches/queue (the post-ingest chain catch-up)", async () => {
    // Render with one ACTIVE job — page mounts, syncJobsInitialized
    // pre-seeds notifiedJobs (so previously-completed jobs from the
    // initial fetch don't toast).
    mockSyncJobs.value = [{ id: "sj-1", scope: "org", status: "active", error: null }];
    const { rerender } = renderSettings();

    // No completion toast yet — job is still active.
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Sync complete" }));

    // Simulate the polling cycle observing the job flip to "done".
    mockSyncJobs.value = [{ id: "sj-1", scope: "org", status: "done", error: null }];
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Sync complete" }),
      );
    });
    // Post-ingest chain runs async on the backend; the UI must refresh
    // these surfaces so the new repo (matched or undocumented) lands
    // without a manual page reload.
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["repos"] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["freshness"] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["matches", "queue"] });
  });

  it("schedules a follow-up invalidation ~30s later for the rest of the chain", async () => {
    // Spy on setTimeout BEFORE the rerender so we can assert it was
    // scheduled with the right delay. Avoids the messiness of fake-timer
    // interactions with React's effect scheduling.
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");

    mockSyncJobs.value = [{ id: "sj-2", scope: "org", status: "active", error: null }];
    const { rerender } = renderSettings();
    setTimeoutSpy.mockClear();

    mockSyncJobs.value = [{ id: "sj-2", scope: "org", status: "done", error: null }];
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    // Find the invocation with delay=30_000 — that's the post-chain refresh.
    const delayedCall = setTimeoutSpy.mock.calls.find((c) => c[1] === 30_000);
    expect(delayedCall).toBeDefined();

    // Manually invoke the scheduled callback to verify it issues another
    // freshness invalidation (matches the production runtime path).
    const beforeCount = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "freshness",
    ).length;
    (delayedCall![0] as () => void)();
    const afterCount = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "freshness",
    ).length;
    expect(afterCount).toBeGreaterThan(beforeCount);

    setTimeoutSpy.mockRestore();
  });

  it("a sync_job that transitions to 'failed' toasts but does NOT invalidate freshness (no chain ran)", async () => {
    // The freshness invalidation is gated on the chain having actually
    // run — which only happens on success. A failed sync_job means the
    // ingest crashed; there's no new state to refetch, and invalidating
    // freshness would just thrash the cache for nothing.
    mockSyncJobs.value = [{ id: "sj-fail", scope: "org", status: "active", error: null }];
    const { rerender } = renderSettings();

    mockSyncJobs.value = [
      { id: "sj-fail", scope: "org", status: "failed", error: "Postgres timeout" },
    ];
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Sync failed", variant: "destructive" }),
      );
    });
    // Negative assertion: NO freshness or matches/queue invalidation on
    // failure. (repos may still have been invalidated by the manual sync
    // dispatch earlier — we only assert about the post-completion path.)
    const freshnessInvals = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "freshness",
    );
    const queueInvals = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "matches",
    );
    expect(freshnessInvals).toHaveLength(0);
    expect(queueInvals).toHaveLength(0);
  });

  it("does NOT toast or invalidate on initial mount when the job was already 'done' before the page loaded", async () => {
    // Pre-seed: the job is already done at mount time. The page should
    // record it in notifiedJobs without firing a toast (avoid spamming
    // "Sync complete" every time the user opens Settings).
    mockSyncJobs.value = [{ id: "sj-old", scope: "org", status: "done", error: null }];
    renderSettings();

    // Give effects a chance to run — but no toast or invalidations should fire.
    await new Promise((r) => setTimeout(r, 50));
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Sync complete" }));
    // freshness/queue invalidations are guarded by the toast — they shouldn't fire either.
    const freshnessInvals = mockInvalidateQueries.mock.calls.filter(
      (c) => Array.isArray(c[0]?.queryKey) && c[0].queryKey[0] === "freshness",
    );
    expect(freshnessInvals).toHaveLength(0);
  });
});
