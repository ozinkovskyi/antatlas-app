import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

// AppSidebar smoke tests. Pinned in response to the Option D refactor
// adding a new "Coverage gaps" nav item between Freshness and Review
// queue (formerly named "Undocumented" — renamed when the surface
// gained multiple coverage-gap kinds).
// Goal is regression prevention on the nav structure — order, routes,
// active-state highlighting, beta badges, GitHub footer conditional —
// not deep behaviour. The sidebar otherwise has no test coverage.

const mockUseSettings = vi.fn();

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => mockUseSettings(),
}));

import AppSidebar from "../components/dashboard/AppSidebar";

// M2 — Architecture + Feature trails are gated by `VITE_SHOW_PLACEHOLDER_NAV`
// which is unset in the test env (and prod), so they don't render. The
// β-badge test that asserted on them was removed for the same reason.
// 2026-05-16 — Limitations is gated the same way (transparency page is
// useful internally but premature to surface to pilot users).
const NAV_EXPECTED = [
  { href: "/dashboard", label: "Freshness" },
  { href: "/dashboard/coverage-gaps", label: "Coverage gaps" },
  { href: "/dashboard/review", label: "Review queue" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

function renderSidebar(opts: { collapsed?: boolean; pathname?: string } = {}) {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[opts.pathname ?? "/dashboard"]}>
        <AppSidebar collapsed={opts.collapsed ?? false} onToggle={vi.fn()} />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

describe("AppSidebar — nav structure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseSettings.mockReturnValue({ data: { github: { connected: false, accountLogin: null } } });
  });

  it("renders every expected nav item with the correct label and href", () => {
    renderSidebar();
    for (const item of NAV_EXPECTED) {
      const link = screen.getByRole("link", { name: new RegExp(item.label, "i") });
      expect(link.getAttribute("href")).toBe(item.href);
    }
  });

  it("Coverage gaps sits between Freshness and Review queue (pipeline order)", () => {
    renderSidebar();
    const links = screen.getAllByRole("link");
    const labels = links.map((l) => l.textContent?.replace(/β/, "").trim() ?? "");
    const freshnessIdx = labels.findIndex((l) => l === "Freshness");
    const gapsIdx = labels.findIndex((l) => l === "Coverage gaps");
    const reviewIdx = labels.findIndex((l) => l === "Review queue");
    expect(gapsIdx).toBe(freshnessIdx + 1);
    expect(reviewIdx).toBe(gapsIdx + 1);
  });

  it("active-state highlighting picks the Coverage gaps item when on /dashboard/coverage-gaps", () => {
    renderSidebar({ pathname: "/dashboard/coverage-gaps" });
    const gapsLink = screen.getByRole("link", { name: /Coverage gaps/i });
    expect(gapsLink.className).toContain("border-accent");
    // Sibling Freshness link should NOT carry the active border-accent.
    const freshnessLink = screen.getByRole("link", { name: /^Freshness$/i });
    expect(freshnessLink.className).not.toContain("border-accent");
  });

  it("Freshness highlights only on exact /dashboard, not on /dashboard/coverage-gaps (specific-route guard)", () => {
    // The Freshness item uses an exact-match check (location.pathname === "/dashboard")
    // because every other dashboard item starts with /dashboard/. Without that guard
    // Freshness would always look active. Pin the guard.
    renderSidebar({ pathname: "/dashboard/coverage-gaps" });
    const freshnessLink = screen.getByRole("link", { name: /^Freshness$/i });
    expect(freshnessLink.className).not.toContain("border-accent");
  });

it("collapsed mode hides text labels (icons + title-attribute remain so the rail is still navigable)", () => {
    renderSidebar({ collapsed: true });
    const link = screen.getByRole("link", { name: /Freshness/i });
    // Label text inside the link is hidden when collapsed; only the
    // accessible name from `title` survives. The label span isn't rendered.
    expect(link.querySelector("span")).toBeNull();
    expect(link.getAttribute("title")).toBe("Freshness");
  });

  it("GitHub footer link is hidden when github.connected is false", () => {
    const { container } = renderSidebar();
    // Tooltip content with the accessible name "Open GitHub" lives in a
    // Radix portal that only mounts on hover. Query by href shape instead.
    const ghLinks = container.querySelectorAll('a[href^="https://github.com/"]');
    expect(ghLinks).toHaveLength(0);
  });

  it("GitHub footer link points at the account when github.connected is true", () => {
    mockUseSettings.mockReturnValue({
      data: { github: { connected: true, accountLogin: "acme-org" } },
    });
    const { container } = renderSidebar();
    const ghLink = container.querySelector('a[href="https://github.com/acme-org"]') as HTMLAnchorElement | null;
    expect(ghLink).not.toBeNull();
    expect(ghLink!.getAttribute("target")).toBe("_blank");
    expect(ghLink!.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
