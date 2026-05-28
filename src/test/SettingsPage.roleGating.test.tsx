import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// S2.5 — Owner-only PUT forms are hidden for Approvers / Viewers.
// Test pins: Advanced settings disclosure (which mounts the 3 PUT
// panels) is absent for non-Owners. Approvers/Viewers should also not
// see the per-repo delete (Trash2) buttons.

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => {
  const real = await importOriginal<typeof import("@tanstack/react-query")>();
  return { ...real, useQueryClient: () => ({ invalidateQueries: vi.fn() }) };
});
vi.mock("@/hooks/useDensity", () => ({
  useDensity: () => ({ density: "default", setDensity: vi.fn() }),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    data: {
      github: { connected: false },
      confluence: { connected: false },
      slack: { connected: false },
      champions: [],
    },
  }),
}));
vi.mock("@/hooks/useTeamMembers", () => ({
  useTeamMembers: () => ({ data: { members: [], memberCap: 10, membersActive: 0, pendingRejections: [] }, isLoading: false, isError: false }),
  useUpdateMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveMember: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useAuditLog", () => ({
  useAuditEvents: () => ({ data: { items: [], total: 0, page: 1, pageSize: 20 }, isLoading: false, isError: false }),
}));

vi.mock("@/hooks/useRepos", () => ({
  useRepos: () => ({
    data: [
      {
        id: "repo-1",
        fullName: "acme/payments",
        fileCount: 50,
        language: "TypeScript",
        lastSyncedAt: "2026-05-01T00:00:00Z",
      },
    ],
  }),
  useDeleteRepo: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useSyncStatus", () => ({
  useSyncStatus: () => ({ data: [], hasActiveOrgSync: false, getRepoSync: () => null }),
}));

vi.mock("@/components/settings/FreshnessTuningPanel", () => ({
  FreshnessTuningPanel: () => <div data-testid="freshness-tuning-stub" />,
}));
vi.mock("@/components/settings/RetentionPanel", () => ({
  RetentionPanel: () => <div data-testid="retention-stub" />,
}));
vi.mock("@/components/settings/DrafterBudgetPanel", () => ({
  DrafterBudgetPanel: () => <div data-testid="drafter-budget-stub" />,
}));
vi.mock("@/components/settings/UsagePanel", () => ({
  UsagePanel: () => <div data-testid="usage-panel-stub" />,
}));
vi.mock("@/components/settings/UsageHistoryPanel", () => ({
  UsageHistoryPanel: () => <div data-testid="usage-history-stub" />,
}));

const mockUseMe = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useMe", () => ({
  useMe: () => mockUseMe(),
}));

import SettingsPage from "../pages/SettingsPage";
import { TooltipProvider } from "../components/ui/tooltip";

function renderPage() {
  return render(
    <TooltipProvider>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

describe("SettingsPage — S2.5 Owner-only forms", () => {
  it("Owner sees the Advanced settings disclosure + per-repo delete button", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-1",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderPage();
    expect(screen.getByTestId("settings-advanced-block")).toBeInTheDocument();
    expect(screen.getByTestId("settings-advanced-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("settings-ai-usage-block")).toBeInTheDocument();
    expect(screen.getByTestId("settings-ai-usage-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("repo-delete-repo-1")).toBeInTheDocument();
  });

  it("Approver does NOT see Advanced settings or per-repo delete", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-2",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Approver", joinedAt: "2026-02-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderPage();
    expect(screen.queryByTestId("settings-advanced-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-advanced-toggle")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-ai-usage-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-ai-usage-toggle")).not.toBeInTheDocument();
    expect(screen.queryByTestId("repo-delete-repo-1")).not.toBeInTheDocument();
  });

  it("Viewer does NOT see Advanced settings or per-repo delete", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-3",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Viewer", joinedAt: "2026-03-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderPage();
    expect(screen.queryByTestId("settings-advanced-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-ai-usage-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("repo-delete-repo-1")).not.toBeInTheDocument();
  });

  it("orphan (no membership) also lands on the read-only path", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-orphan",
        org: { id: "o-1", name: "Acme" },
        membership: undefined,
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderPage();
    expect(screen.queryByTestId("settings-advanced-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-ai-usage-block")).not.toBeInTheDocument();
    expect(screen.queryByTestId("repo-delete-repo-1")).not.toBeInTheDocument();
  });
});
