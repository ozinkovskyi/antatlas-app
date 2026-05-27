import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// S2.3 — TopBar surfaces the caller's role in the chrome so users know
// what they can do before clicking anything. Test pins:
//   • chip renders when useMe returns a membership
//   • chip is hidden when membership is missing (org with no membership row)
//   • per-role tone class

const mockUseMe = vi.fn();
const mockUseUser = vi.fn();
const mockUseClerk = vi.fn();
const mockUseNavigate = vi.fn(() => vi.fn());

vi.mock("../hooks/useMe", () => ({
  useMe: () => mockUseMe(),
}));
vi.mock("@clerk/clerk-react", () => ({
  useUser: () => mockUseUser(),
  useClerk: () => mockUseClerk(),
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const real = await importOriginal<typeof import("react-router-dom")>();
  return { ...real, useNavigate: () => mockUseNavigate() };
});

import TopBar from "../components/dashboard/TopBar";

const renderBar = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <TopBar />
      </TooltipProvider>
    </MemoryRouter>,
  );

describe("TopBar — role chip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUser.mockReturnValue({ user: { firstName: "Alice", lastName: "Owner", primaryEmailAddress: { emailAddress: "a@acme.com" } } });
    mockUseClerk.mockReturnValue({ signOut: vi.fn() });
  });

  it("renders an Owner chip when membership.role === 'Owner'", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-1",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Owner", joinedAt: "2026-01-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderBar();
    const chip = screen.getByTestId("topbar-role-chip");
    expect(chip).toHaveAttribute("data-role", "Owner");
    expect(chip.className).toMatch(/text-success/);
  });

  it("renders an Approver chip with accent tone", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-2",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Approver", joinedAt: "2026-02-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderBar();
    const chip = screen.getByTestId("topbar-role-chip");
    expect(chip).toHaveAttribute("data-role", "Approver");
    expect(chip.className).toMatch(/text-accent/);
  });

  it("renders a Viewer chip with muted tone", () => {
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-3",
        org: { id: "o-1", name: "Acme" },
        membership: { role: "Viewer", joinedAt: "2026-03-01T00:00:00Z" },
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderBar();
    const chip = screen.getByTestId("topbar-role-chip");
    expect(chip).toHaveAttribute("data-role", "Viewer");
    expect(chip.className).toMatch(/text-muted-foreground/);
  });

  it("hides the chip entirely when /api/v1/me returns no membership", () => {
    // Edge case: orphan user (no OrganizationMember row yet). The chip
    // must NOT render with an empty / "undefined" value — that would be
    // a confusing UI footprint.
    mockUseMe.mockReturnValue({
      data: {
        userId: "u-orphan",
        org: { id: "o-1", name: "Acme" },
        membership: undefined,
        connections: { github: { connected: false }, confluence: { connected: false } },
      },
    });
    renderBar();
    expect(screen.queryByTestId("topbar-role-chip")).not.toBeInTheDocument();
  });
});
