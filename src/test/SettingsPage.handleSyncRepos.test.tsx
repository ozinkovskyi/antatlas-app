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

vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({ data: { userId: "u-1", org: { id: "org-1", name: "Acme", clerkOrgId: null }, connections: { github: { connected: true }, confluence: { connected: false } } } }),
}));

vi.mock("@/hooks/useRepos", () => ({
  useRepos: () => ({ data: [{ id: "repo-1", fullName: "acme/api", language: "ts", fileCount: 100, lastSyncedAt: null }] }),
  useDeleteRepo: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useSyncStatus", () => ({
  useSyncStatus: () => ({
    data: [],
    hasActiveOrgSync: false,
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

import SettingsPage from "../pages/SettingsPage";

function renderSettings() {
  return render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

describe("SettingsPage handleSyncRepos — toast branches (aad738b)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
