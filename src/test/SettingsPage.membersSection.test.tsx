import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// S2.2 — Owner / Approver / Viewer chips render on every member row.
// The test pins the chip presence + per-role styling so a future redesign
// doesn't silently drop the visual signal.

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
vi.mock("@/hooks/useAuditLog", () => ({
  useAuditEvents: () => ({ data: { items: [], total: 0, page: 1, pageSize: 20 }, isLoading: false, isError: false }),
}));

const MEMBERS = [
  {
    id: "mem-1",
    clerkUserId: "user_alice",
    displayName: "Alice Owner",
    email: "alice@acme.com",
    role: "Owner" as const,
    joinedAt: "2026-01-01T00:00:00Z",
    deactivatedAt: null,
  },
  {
    id: "mem-2",
    clerkUserId: "user_bob",
    displayName: "Bob Approver",
    email: "bob@acme.com",
    role: "Approver" as const,
    joinedAt: "2026-02-01T00:00:00Z",
    deactivatedAt: null,
  },
  {
    id: "mem-3",
    clerkUserId: "user_carol",
    displayName: "Carol Viewer",
    email: "carol@acme.com",
    role: "Viewer" as const,
    joinedAt: "2026-03-01T00:00:00Z",
    deactivatedAt: null,
  },
];

// useTeamMembers now returns the full response shape: members +
// memberCap + membersActive + pendingRejections. Reusable for cap-header
// tests below.
const TEAM_DATA = {
  members: MEMBERS,
  memberCap: 10,
  membersActive: 3,
  pendingRejections: [],
};
vi.mock("@/hooks/useTeamMembers", () => ({
  useTeamMembers: () => ({ data: TEAM_DATA, isLoading: false, isError: false }),
  useUpdateMemberRole: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveMember: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useMe", () => ({
  useMe: () => ({
    data: {
      userId: "user_alice",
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

describe("SettingsPage — members role chips", () => {
  it("renders one chip per role with the role label visible", () => {
    renderPage();
    expect(screen.getByTestId("role-chip-owner")).toHaveAttribute("data-role", "Owner");
    expect(screen.getByTestId("role-chip-approver")).toHaveAttribute("data-role", "Approver");
    expect(screen.getByTestId("role-chip-viewer")).toHaveAttribute("data-role", "Viewer");
  });

  it("Owner chip carries the success-tone classes (positive signal)", () => {
    renderPage();
    const owner = screen.getByTestId("role-chip-owner");
    expect(owner.className).toMatch(/text-success/);
  });

  it("Approver chip carries accent-tone classes (informational)", () => {
    renderPage();
    const approver = screen.getByTestId("role-chip-approver");
    expect(approver.className).toMatch(/text-accent/);
  });

  it("Viewer chip carries muted classes (read-only)", () => {
    renderPage();
    const viewer = screen.getByTestId("role-chip-viewer");
    expect(viewer.className).toMatch(/text-muted-foreground/);
  });

  it("does not duplicate the role text in the meta line below the chip", () => {
    // Regression guard: chip + meta-line both saying "Owner" would be visual noise.
    // Also (2026-05-27): the meta line is now the email only — "joined <date>"
    // was removed per pilot feedback (visual noise; joined-date lives in audit).
    renderPage();
    const rows = screen.getAllByTestId("team-member-row");
    const ownerRow = rows.find((r) => r.textContent?.includes("Alice Owner"));
    expect(ownerRow).toBeDefined();
    const meta = ownerRow!.querySelector(".text-2xs.text-muted-foreground");
    expect(meta?.textContent).toBe("alice@acme.com");
    expect(meta?.textContent).not.toMatch(/Owner/);
    expect(meta?.textContent).not.toMatch(/joined/);
  });

  // ── 10M tier sprint — cap indicator + Pilot chip on the section header

  it("renders 'membersActive / memberCap members' in the section header", () => {
    renderPage();
    const cap = screen.getByTestId("org-members-cap");
    expect(cap.textContent).toMatch(/3\s*\/\s*10 members/);
  });

  it("hides the email meta line when displayName equals the email (Clerk fallback)", () => {
    // Clerk users without a set name fall back to their email as the
    // display name. Showing the email AGAIN below the name reads as
    // duplication; the row should be one identity line, not two.
    const previous = [...MEMBERS];
    try {
      TEAM_DATA.members = [
        {
          id: "mem-dup",
          clerkUserId: "user_dup",
          displayName: "duplicate@example.com",
          email: "duplicate@example.com",
          role: "Owner",
          joinedAt: "2026-01-01T00:00:00Z",
          deactivatedAt: null,
        },
        // Second row so the "only Owner" empty-state path doesn't fire.
        {
          id: "mem-dup-2",
          clerkUserId: "user_dup_2",
          displayName: "Second User",
          email: "second@example.com",
          role: "Approver",
          joinedAt: "2026-01-02T00:00:00Z",
          deactivatedAt: null,
        },
      ];
      renderPage();
      const row = screen.getAllByTestId("team-member-row").find((r) =>
        r.textContent?.includes("duplicate@example.com"),
      );
      expect(row).toBeDefined();
      // Email should appear exactly ONCE in the row text.
      const matches = row!.textContent!.match(/duplicate@example\.com/g) ?? [];
      expect(matches).toHaveLength(1);
    } finally {
      TEAM_DATA.members = previous;
    }
  });

  it("does NOT render the 'Active' green text (only Deactivated badge surfaces the exception)", () => {
    renderPage();
    // All three default members are active; the row should NOT
    // surface a positive-state label (it'd be noise on every row).
    const rows = screen.getAllByTestId("team-member-row");
    for (const row of rows) {
      expect(row.textContent).not.toMatch(/Active/);
    }
  });

  it("paints the numerator amber when at cap (3/3)", () => {
    // Update the mock to put the team at cap. TEAM_DATA is a const so we
    // mutate carefully — vitest caches modules, but a property assignment
    // here lands before the next render.
    TEAM_DATA.memberCap = 3;
    TEAM_DATA.membersActive = 3;
    try {
      renderPage();
      const cap = screen.getByTestId("org-members-cap");
      const numerator = cap.querySelector("span");
      expect(numerator?.className).toMatch(/amber/);
    } finally {
      TEAM_DATA.memberCap = 10;
      TEAM_DATA.membersActive = 3;
    }
  });
});
