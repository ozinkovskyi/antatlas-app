import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Pins the "Recent activity" 5-row cap + "Show all / Show fewer" toggle.
// A busy org's audit trail would otherwise push every other Settings
// section below the fold.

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
  useTeamMembers: () => ({
    data: { members: [], memberCap: 10, membersActive: 0, pendingRejections: [] },
    isLoading: false,
    isError: false,
  }),
  useUpdateMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveMember: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({
    data: {
      userId: "u-1",
      org: { id: "org-1", name: "Acme", clerkOrgId: null },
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
vi.mock("@clerk/clerk-react", () => ({
  useOrganizationList: () => ({ isLoaded: true, userMemberships: { data: [] } }),
}));
vi.mock("@/hooks/useLinkClerkOrg", () => ({
  useLinkClerkOrg: () => ({ mutate: vi.fn(), isPending: false }),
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

function makeEvent(n: number) {
  return {
    id: `ev-${n}`,
    action: `settings.event.n${n}`,
    entityType: null,
    entityId: null,
    metadata: null,
    actor: null,
    createdAt: new Date(2026, 4, 1 + n, 12, 0, 0).toISOString(),
  };
}

const auditState = vi.hoisted(() => ({
  items: [] as ReturnType<typeof Object>[],
}));

vi.mock("@/hooks/useAuditLog", () => ({
  useAuditEvents: () => ({
    data: { items: auditState.items, total: auditState.items.length, page: 1, pageSize: 20 },
    isLoading: false,
    isError: false,
  }),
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

describe("SettingsPage — Recent activity 5-row cap + toggle", () => {
  beforeEach(() => {
    auditState.items = [];
  });

  it("renders all rows when total ≤ 5 and shows no toggle", () => {
    auditState.items = [makeEvent(1), makeEvent(2), makeEvent(3)];
    renderPage();
    expect(screen.getAllByTestId("audit-event-row")).toHaveLength(3);
    expect(screen.queryByTestId("recent-activity-toggle")).toBeNull();
  });

  it("clamps at 5 rows by default when total > 5; toggle reveals the rest", () => {
    auditState.items = Array.from({ length: 8 }, (_, i) => makeEvent(i + 1));
    renderPage();
    expect(screen.getAllByTestId("audit-event-row")).toHaveLength(5);

    const toggle = screen.getByTestId("recent-activity-toggle");
    expect(toggle.textContent).toMatch(/Show all 8 events/);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    expect(screen.getAllByTestId("audit-event-row")).toHaveLength(8);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toMatch(/Show fewer/);

    fireEvent.click(toggle);
    expect(screen.getAllByTestId("audit-event-row")).toHaveLength(5);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows toggle exactly at threshold + 1 (6 events)", () => {
    auditState.items = Array.from({ length: 6 }, (_, i) => makeEvent(i + 1));
    renderPage();
    expect(screen.getAllByTestId("audit-event-row")).toHaveLength(5);
    expect(screen.getByTestId("recent-activity-toggle").textContent).toMatch(
      /Show all 6 events/,
    );
  });

  it("renders header event count of the FULL list, not the visible slice", () => {
    auditState.items = Array.from({ length: 12 }, (_, i) => makeEvent(i + 1));
    renderPage();
    // The "12 events" label sits next to the section title, not on the
    // toggle. Verify the header text reflects the full count.
    const header = screen.getByText("Recent activity").parentElement!;
    expect(header.textContent).toMatch(/12 events/);
  });
});
