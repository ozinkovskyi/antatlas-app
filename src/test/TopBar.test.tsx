import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// S2.3 — TopBar surfaces the caller's role inside the Account dropdown
// (moved out of the always-visible header on 2026-05-27 — see TopBar
// docstring). Tests open the dropdown via the account-trigger button,
// then assert chip presence + per-role tone. Orphan users (no
// membership) get no row at all.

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

// Radix DropdownMenu uses pointerEvents/PointerCapture which jsdom can't
// dispatch from fireEvent.click — content stays gated. Stub the menu so
// the trigger renders as its child and content renders inline. Tests can
// then read role-chip + role-row directly without orchestrating the
// pointer dance. Layout-wise this is equivalent (Trigger uses `asChild`
// in TopBar, so the actual rendered DOM in production is the same button).
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onSelect }: { children: React.ReactNode; onSelect?: () => void }) => (
    <div onClick={onSelect}>{children}</div>
  ),
  DropdownMenuLabel: ({ children, ...rest }: { children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) => (
    <div {...rest}>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
}));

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
    expect(screen.queryByTestId("topbar-role-row")).not.toBeInTheDocument();
  });
});
