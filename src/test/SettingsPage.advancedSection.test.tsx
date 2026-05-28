import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Pins the "Advanced settings" disclosure that hides Freshness tuning
// and Data retention behind a single collapsible toggle. The two
// panels are org-policy knobs most users never touch, so the default
// Settings view should not render them.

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
vi.mock("@/hooks/useTeamMembers", () => ({ useTeamMembers: () => ({ data: { members: [], memberCap: 10, membersActive: 0, pendingRejections: [] }, isLoading: false, isError: false }), useUpdateMemberRole: () => ({ mutate: vi.fn(), isPending: false }), useRemoveMember: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/useAuditLog", () => ({ useAuditEvents: () => ({ data: { items: [], total: 0, page: 1, pageSize: 20 }, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({
    data: {
      userId: "u-1",
      org: { id: "org-1", name: "Acme", clerkOrgId: null },
      // S2.5 — Advanced settings is Owner-only. Owner is the default for
      // this test so the disclosure renders and the existing toggle
      // assertions still hold.
      membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" },
      connections: { github: { connected: false }, confluence: { connected: false } },
    },
  }),
}));
vi.mock("@/hooks/useRepos", () => ({
  useRepos: () => ({ data: [] }),
  useDeleteRepo: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useSyncStatus", () => ({
  useSyncStatus: () => ({ data: [], hasActiveOrgSync: false, getRepoSync: () => null }),
}));

// L2 — ClerkOrgSection (mounted by SettingsPage for Owner) reads
// useOrganizationList from Clerk SDK. Tests don't care about its output;
// stub to empty so the section renders the empty/loading state cleanly.
vi.mock("@clerk/clerk-react", () => ({
  useOrganizationList: () => ({ isLoaded: true, userMemberships: { data: [] } }),
}));
vi.mock("@/hooks/useLinkClerkOrg", () => ({
  useLinkClerkOrg: () => ({ mutate: vi.fn(), isPending: false }),
}));

// Stub the heavy panels with identifiable markers — the test only
// cares whether they're in the DOM, not what they render.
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

describe("SettingsPage — Advanced settings disclosure", () => {
  // Panels stay MOUNTED in both states — the disclosure uses a
  // CSS grid-rows-[0fr]/[1fr] height transition rather than
  // conditional rendering. This keeps the expand animation smooth
  // and lets the panels' data pre-load before the user opens. Tests
  // pin the aria/data flag flips, not panel presence.

  it("is collapsed by default (aria-expanded=false, data-expanded=false)", () => {
    renderPage();
    const toggle = screen.getByTestId("settings-advanced-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const content = screen.getByTestId("settings-advanced-content");
    expect(content).toHaveAttribute("data-expanded", "false");
  });

  it("expands on click — aria-expanded + data-expanded flip to true together", () => {
    renderPage();
    const toggle = screen.getByTestId("settings-advanced-toggle");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("settings-advanced-content")).toHaveAttribute("data-expanded", "true");
    expect(screen.getByTestId("freshness-tuning-stub")).toBeInTheDocument();
    expect(screen.getByTestId("retention-stub")).toBeInTheDocument();
  });

  it("collapses again on second click (idempotent toggle)", () => {
    renderPage();
    const toggle = screen.getByTestId("settings-advanced-toggle");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("settings-advanced-content")).toHaveAttribute("data-expanded", "false");
  });
});
